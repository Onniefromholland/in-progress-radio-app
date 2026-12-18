import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import LiveScreen, { Y } from './LiveScreen';
import { useArtwork } from './artwork';
import { StatusBar } from 'expo-status-bar';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { CONFIG } from './config';
import { LiveFailover } from './failover';
import { CarPlay } from './modules/ipr-carplay/src';
import * as WebBrowser from 'expo-web-browser';
import {
  Episode,
  NowPlaying,
  Profile,
  fetchProfiles,
  findProfile,
  Slot,
  currentSlot,
  fetchNowPlaying,
  fetchPodcasts,
  fetchSchedule,
  toBlocks,
  todayIndex,
} from './api';

const BG = '#000000';
const CARD = '#171717';
const MUTED = '#9a9a9a';
const DAYS = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
const DAYS_FULL = ['Maandag', 'Dinsdag', 'Woensdag', 'Donderdag', 'Vrijdag', 'Zaterdag', 'Zondag'];
const hh = (h: number) => String(h % 24).padStart(2, '0') + ':00';

type Tab = 'live' | 'schema' | 'podcasts' | 'djs' | 'meer';
type Source = { kind: 'live' } | { kind: 'episode'; ep: Episode };

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}

function Main() {
  const [tab, setTab] = useState<Tab>('live');
  const insets = useSafeAreaInsets();
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const [source, setSource] = useState<Source | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [np, setNp] = useState<NowPlaying>({ current: null, history: [] });
  const [slots, setSlots] = useState<Slot[]>([]);
  const [episodes, setEpisodes] = useState<Episode[] | null>(null);
  const [clock, setClock] = useState(new Date());

  // ---------- data ----------
  const loadNp = useCallback(() => fetchNowPlaying().then(setNp).catch(() => {}), []);
  const loadSchedule = useCallback(() => fetchSchedule().then(setSlots).catch(() => {}), []);
  const loadPodcasts = useCallback(
    () => fetchPodcasts().then(setEpisodes).catch(() => setEpisodes([])),
    [],
  );

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(
      () => {},
    );
    loadNp();
    loadSchedule();
    if (CarPlay) loadPodcasts(); // CarPlay toont de podcastlijst meteen
    const a = setInterval(loadNp, 15000);
    const b = setInterval(() => setClock(new Date()), 30000);
    const c = setInterval(loadSchedule, 15 * 60000);
    return () => [a, b, c].forEach(clearInterval);
  }, []);

  useEffect(() => {
    if (tab === 'podcasts' && episodes === null) loadPodcasts();
  }, [tab]);

  const onAir = currentSlot(slots, clock);

  // Bij een vooraf opgenomen show stuurt de stream vaak "In Progress Radio – Radio Show": toon dan de show
  const liveMeta = useMemo(() => {
    const c = np.current;
    const placeholder = !c || /in progress radio/i.test(c.artist) || /radio show/i.test(c.title);
    if (placeholder && onAir) return { title: onAir.show, artist: onAir.dj };
    if (c) return { title: c.title, artist: c.artist };
    return { title: CONFIG.stationName, artist: CONFIG.slogan };
  }, [np, onAir]);

  // Albumhoes van het nummer dat nu speelt (alleen bij een echt nummer, niet bij "Radio Show")
  const realTrack = !!np.current && !/in progress radio/i.test(np.current.artist) && !/radio show/i.test(np.current.title);
  const cover = useArtwork(np.current?.artist, np.current?.title, realTrack);

  const lockMeta = useMemo(() => {
    if (source?.kind === 'episode')
      return { title: source.ep.title, artist: CONFIG.stationName, albumTitle: 'Podcast', artworkUrl: source.ep.image || CONFIG.artworkUrl };
    return { title: liveMeta.title, artist: liveMeta.artist, albumTitle: CONFIG.stationName, artworkUrl: cover || onAir?.photo || CONFIG.artworkUrl };
  }, [source, liveMeta, onAir, cover]);

  // ---------- playback ----------
  const lockMetaRef = useRef(lockMeta);
  lockMetaRef.current = lockMeta;

  const load = (uri: string, live: boolean, title?: string) => {
    try {
      player.replace({ uri });
      player.play();
      player.setActiveForLockScreen(true, live ? lockMetaRef.current : { ...lockMetaRef.current, title: title || '' }, {
        showSeekForward: !live,
        showSeekBackward: !live,
      });
    } catch {
      setError('Afspelen lukt niet. Controleer je internetverbinding.');
    }
  };

  // Live: hoofdstream met automatische overschakeling naar de reservestream
  const failover = useRef<LiveFailover | null>(null);
  const [, rerender] = useState(0);
  if (!failover.current) failover.current = new LiveFailover((uri) => load(uri, true), () => rerender((n) => n + 1));

  const playSource = (s: Source) => {
    setError(null);
    setSource(s);
    if (s.kind === 'live') {
      failover.current!.start();
    } else {
      failover.current!.stop();
      load(s.ep.url, false, s.ep.title);
    }
  };

  const stop = () => {
    failover.current!.stop();
    setSource(null);
    try {
      player.pause();
      player.setActiveForLockScreen(false);
    } catch {}
  };

  const toggleLive = () => (source?.kind === 'live' && !userPaused ? stop() : playSource({ kind: 'live' }));

  useEffect(() => {
    if (source) {
      try {
        player.updateLockScreenMetadata(lockMeta);
      } catch {}
    }
  }, [lockMeta]);

  // Live stream bewaken: fout, server vol/stream weg of >15 s hangen -> herkansing, daarna reservestream.
  // Een pauze van de luisteraar zelf (vergrendelscherm, CarPlay, oordopjes) wordt herkend en met rust gelaten.
  useEffect(() => {
    if (source?.kind !== 'live') return;
    failover.current!.update(status);
  }, [status.playing, status.isBuffering, status.timeControlStatus, status.playbackState, status.error, source]);

  // Op pauze (zelf gekozen)? Dan toont de knop "afspelen" i.p.v. laden.
  const userPaused =
    status.timeControlStatus === 'paused' && (source?.kind !== 'live' || failover.current!.userPaused);

  useEffect(() => () => failover.current?.stop(), []);

  // ---------- CarPlay ----------
  const playRef = useRef(playSource);
  playRef.current = playSource;
  const episodesRef = useRef(episodes);
  episodesRef.current = episodes;
  const sourceRef = useRef(source);
  sourceRef.current = source;

  useEffect(() => {
    if (!CarPlay) return;
    const sub = CarPlay.addListener('onCommand', (cmd) => {
      if (cmd.type === 'live') {
        // Automatisch starten bij openen in CarPlay: niet onderbreken als er al iets speelt
        if (cmd.auto && sourceRef.current) return;
        playRef.current({ kind: 'live' });
      } else if (cmd.type === 'podcast') {
        const ep = episodesRef.current?.find((e) => e.url === cmd.url) ?? { title: cmd.title || CONFIG.stationName, date: '', url: cmd.url };
        playRef.current({ kind: 'episode', ep });
      }
    });
    CarPlay.ready();
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!CarPlay || !episodes) return;
    try {
      CarPlay.setPodcasts(
        episodes.slice(0, 25).map((e) => ({
          title: e.title,
          url: e.url,
          detail: [e.date, e.duration].filter(Boolean).join(' · '),
          image: e.image || '',
        })),
      );
    } catch {}
  }, [episodes]);

  useEffect(() => {
    if (!CarPlay) return;
    try {
      CarPlay.setLiveInfo(liveMeta.title || 'Live radio', liveMeta.artist || CONFIG.slogan);
    } catch {}
  }, [liveMeta]);

  const liveOn = source?.kind === 'live';
  const liveLoading = liveOn && !status.playing && !userPaused;

  return (
    <View style={s.root}>
      <StatusBar style="light" />
      {tab !== 'live' && (
        <View style={[s.topbar, { paddingTop: 10 + insets.top }]}>
          <Text style={s.brand}>
            IN PROGRESS <Text style={{ color: Y }}>RADIO</Text>
          </Text>
        </View>
      )}

      <View style={{ flex: 1 }}>
        {tab === 'live' && (
          <LiveScreen
            np={np}
            slots={slots}
            now={clock}
            title={liveMeta.title}
            cover={cover}
            artist={liveMeta.artist}
            playing={liveOn && status.playing}
            loading={!!liveLoading}
            error={error}
            onToggle={toggleLive}
          />
        )}

        {tab === 'schema' && <Schedule slots={slots} now={clock} onRefresh={loadSchedule} />}

        {tab === 'podcasts' && (
          <FlatList
            data={episodes || []}
            keyExtractor={(e, i) => e.url + i}
            contentContainerStyle={s.pad}
            refreshControl={<RefreshControl refreshing={false} onRefresh={loadPodcasts} tintColor={Y} />}
            ListEmptyComponent={
              <Text style={s.hint}>{episodes === null ? 'Afleveringen worden geladen…' : 'Geen afleveringen gevonden.'}</Text>
            }
            renderItem={({ item }) => {
              const active = source?.kind === 'episode' && source.ep.url === item.url;
              return (
                <Pressable onPress={() => (active ? stop() : playSource({ kind: 'episode', ep: item }))} style={[s.row, s.epRow, active && s.rowActive]}>
                  {item.image ? <Image source={{ uri: item.image }} style={s.thumb} /> : null}
                  <View style={{ flex: 1 }}>
                    <Text style={[s.cardTitle, active && { color: '#000' }]} numberOfLines={2}>{item.title}</Text>
                    <Text style={[s.cardSub, active && { color: '#222' }]}>
                      {[item.date, item.duration].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Text style={[s.epIcon, active && { color: '#000' }]}>{active ? '■' : '▶'}</Text>
                </Pressable>
              );
            }}
          />
        )}

        {tab === 'djs' && <Djs slots={slots} />}

        {tab === 'meer' && (
          <ScrollView contentContainerStyle={s.pad}>
            {CONFIG.links.map((l) => (
              <Pressable key={l.url} onPress={() => Linking.openURL(l.url)} style={({ pressed }) => [s.row, s.linkRow, pressed && { opacity: 0.7 }]}>
                <Text style={s.cardTitle}>{l.label}</Text>
                <Text style={{ color: Y, fontSize: 22 }}>›</Text>
              </Pressable>
            ))}
            <Text style={[s.hint, { marginTop: 24 }]}>© {new Date().getFullYear()} {CONFIG.stationName}</Text>
          </ScrollView>
        )}
      </View>

      {/* mini-speler voor podcasts als je op een ander tabblad zit */}
      {source?.kind === 'episode' && tab !== 'podcasts' && (
        <Pressable onPress={stop} style={s.mini}>
          <Text style={s.miniText} numberOfLines={1}>▶ {source.ep.title}</Text>
          <Text style={s.miniText}>■</Text>
        </Pressable>
      )}

      <SafeAreaView edges={['bottom']} style={s.tabbar}>
        {(
          [
            ['live', '◉', 'Live'],
            ['schema', '▦', 'Schema'],
            ['podcasts', '♫', 'Podcasts'],
            ['djs', '♙', "DJ's"],
            ['meer', '•••', 'Meer'],
          ] as [Tab, string, string][]
        ).map(([k, icon, label]) => (
          <Pressable key={k} onPress={() => setTab(k)} style={s.tabBtn}>
            <Text style={[s.tabIcon, tab === k && { color: Y }]}>{icon}</Text>
            <Text style={[s.tabLabel, tab === k && { color: Y }]}>{label}</Text>
          </Pressable>
        ))}
      </SafeAreaView>
    </View>
  );
}

function Schedule({ slots, now, onRefresh }: { slots: Slot[]; now: Date; onRefresh: () => void }) {
  const [day, setDay] = useState(todayIndex(now));
  const blocks = toBlocks(slots, day);
  const isToday = day === todayIndex(now);
  return (
    <View style={{ flex: 1 }}>
      <View style={s.days}>
        {DAYS.map((d, i) => (
          <Pressable key={d} onPress={() => setDay(i + 1)} style={[s.dayBtn, day === i + 1 && { backgroundColor: Y }]}>
            <Text style={[s.dayText, day === i + 1 && { color: '#000' }]}>{d}</Text>
          </Pressable>
        ))}
      </View>
      <FlatList
        data={blocks}
        keyExtractor={(b) => b.day + '-' + b.start}
        contentContainerStyle={s.pad}
        refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={Y} />}
        ListHeaderComponent={<Text style={[s.label, { marginBottom: 10 }]}>{DAYS_FULL[day - 1].toUpperCase()}</Text>}
        ListEmptyComponent={<Text style={s.hint}>{slots.length ? 'Geen shows op deze dag.' : 'Schema wordt geladen…'}</Text>}
        renderItem={({ item }) => {
          const live = isToday && now.getHours() >= item.start && now.getHours() < item.end;
          return (
            <View style={[s.row, s.epRow, live && s.rowActive]}>
              {item.photo ? <Image source={{ uri: item.photo }} style={s.thumb} /> : null}
              <View style={{ flex: 1 }}>
                <Text style={[s.time, live && { color: '#000' }]}>{hh(item.start)} – {hh(item.end)}</Text>
                <Text style={[s.cardTitle, live && { color: '#000' }]}>{item.show}</Text>
                {!!item.dj && <Text style={[s.cardSub, live && { color: '#222' }]}>{item.dj}</Text>}
              </View>
              {live && <Text style={s.liveBadge}>LIVE</Text>}
            </View>
          );
        }}
      />
    </View>
  );
}

// Profiel openen als Apple-kaart die omhoog schuift (iPhone) / in-app browser (Android),
// met de profielpagina van de website: altijd hetzelfde en actueel als de site.
const openProfile = (url: string) =>
  WebBrowser.openBrowserAsync(url, {
    presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
    controlsColor: Y,
    toolbarColor: '#000000',
    secondaryToolbarColor: '#000000',
    dismissButtonStyle: 'done',
    enableBarCollapsing: true,
    showTitle: true,
  }).catch(() => Linking.openURL(url));

function Djs({ slots }: { slots: Slot[] }) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  useEffect(() => {
    fetchProfiles().then(setProfiles).catch(() => {});
  }, []);

  const list = useMemo(() => {
    const map = new Map<string, { dj: string; shows: Set<string>; photo?: string; times: string[] }>();
    for (let d = 1; d <= 7; d++)
      for (const b of toBlocks(slots, d)) {
        const name = b.dj || b.show;
        if (!name) continue;
        const e = map.get(name) || { dj: name, shows: new Set<string>(), photo: b.photo, times: [] };
        e.shows.add(b.show);
        e.photo = e.photo || b.photo;
        e.times.push(`${DAYS[d - 1]} ${hh(b.start)}`);
        map.set(name, e);
      }
    return [...map.values()]
      .map((e) => ({ ...e, profile: findProfile(profiles, e.dj, [...e.shows]) }))
      .sort((a, b) => a.dj.localeCompare(b.dj));
  }, [slots, profiles]);

  return (
    <FlatList
      data={list}
      keyExtractor={(d) => d.dj}
      contentContainerStyle={s.pad}
      ListEmptyComponent={<Text style={s.hint}>DJ's worden geladen…</Text>}
      renderItem={({ item }) => (
        <Pressable
          disabled={!item.profile}
          onPress={() => item.profile && openProfile(item.profile.url)}
          style={({ pressed }) => [s.row, s.epRow, pressed && { opacity: 0.7 }]}
        >
          {item.photo ? <Image source={{ uri: item.photo }} style={s.avatar} /> : <View style={[s.avatar, { backgroundColor: '#222' }]} />}
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle}>{item.dj}</Text>
            <Text style={s.cardSub} numberOfLines={1}>{[...item.shows].join(', ')}</Text>
            <Text style={[s.time, { marginTop: 2 }]} numberOfLines={1}>{item.times.slice(0, 3).join(' · ')}</Text>
          </View>
          {item.profile ? <Text style={{ color: Y, fontSize: 22, marginLeft: 8 }}>›</Text> : null}
        </Pressable>
      )}
    />
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  topbar: { paddingHorizontal: 16, paddingVertical: 10 },
  brand: { color: '#fff', fontWeight: '900', fontSize: 16, letterSpacing: 1 },
  pad: { padding: 16, paddingBottom: 32 },
  cover: { width: '100%', aspectRatio: 1, borderRadius: 18, backgroundColor: CARD, marginBottom: 18 },
  liveTag: { color: Y, fontWeight: '800', fontSize: 12, letterSpacing: 2, textAlign: 'center' },
  npTitle: { color: '#fff', fontSize: 24, fontWeight: '900', textAlign: 'center', marginTop: 6 },
  npArtist: { color: MUTED, fontSize: 16, textAlign: 'center', marginTop: 2 },
  play: {
    alignSelf: 'center',
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: Y,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    shadowColor: Y,
    shadowOpacity: 0.45,
    shadowRadius: 20,
    elevation: 8,
  },
  playIcon: { fontSize: 38, color: '#000', marginLeft: 4 },
  hint: { color: MUTED, textAlign: 'center', marginTop: 12 },
  card: { backgroundColor: CARD, borderRadius: 14, padding: 14, marginTop: 22 },
  label: { color: Y, fontWeight: '800', fontSize: 12, letterSpacing: 2 },
  cardTitle: { color: '#fff', fontWeight: '800', fontSize: 15 },
  cardSub: { color: MUTED, fontSize: 13, marginTop: 2 },
  row: { backgroundColor: CARD, borderRadius: 12, padding: 12, marginBottom: 8 },
  rowActive: { backgroundColor: Y },
  epRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  linkRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  thumb: { width: 56, height: 56, borderRadius: 8, backgroundColor: '#222' },
  avatar: { width: 56, height: 56, borderRadius: 28 },
  epIcon: { color: Y, fontSize: 20, paddingHorizontal: 6 },
  time: { color: Y, fontWeight: '700', fontSize: 12 },
  liveBadge: { color: '#000', fontWeight: '900', fontSize: 12 },
  days: { flexDirection: 'row', paddingHorizontal: 12, gap: 6, paddingTop: 4 },
  dayBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, backgroundColor: CARD, alignItems: 'center' },
  dayText: { color: '#ccc', fontWeight: '800', fontSize: 13 },
  mini: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: Y,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  miniText: { color: '#000', fontWeight: '800', flexShrink: 1 },
  tabbar: { flexDirection: 'row', backgroundColor: '#000', borderTopWidth: 1, borderTopColor: '#1f1f1f' },
  tabBtn: { flex: 1, alignItems: 'center', paddingTop: 8, paddingBottom: 6 },
  tabIcon: { color: '#777', fontSize: 18 },
  tabLabel: { color: '#777', fontSize: 11, marginTop: 2, fontWeight: '600' },
});
