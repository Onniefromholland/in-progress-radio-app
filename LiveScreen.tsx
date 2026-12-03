import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CONFIG } from './config';
import { NowPlaying, Slot, Track, toBlocks, todayIndex } from './api';
import { useArtwork } from './artwork';

// Kleuren en stijl 1-op-1 uit radio-app/player.css
export const Y = '#fdfa07';
const MUTE = '#b9b9b9';
const DAY_EN = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const hh = (h: number) => String(h % 24).padStart(2, '0') + ':00';

// Net als de website: probeer eerst de uitgeknipte foto (_cutout.png), anders de gewone foto
const cutoutOf = (url?: string) =>
  url && url.startsWith(CONFIG.siteOrigin) ? url.replace(/\.(jpe?g|png|webp)$/i, '_cutout.png') : undefined;

type Props = {
  np: NowPlaying;
  slots: Slot[];
  now: Date;
  title: string;
  artist: string;
  cover?: string | null;
  playing: boolean;
  loading: boolean;
  error: string | null;
  onToggle: () => void;
};

export default function LiveScreen({ np, slots, now, title, artist, cover, playing, loading, error, onToggle }: Props) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [showHistory, setShowHistory] = useState(false);

  // huidige show (aaneengesloten uren samengevoegd) en de volgende
  const today = todayIndex(now);
  const blocks = toBlocks(slots, today);
  const cur = blocks.find((b) => now.getHours() >= b.start && now.getHours() < b.end);
  let next: { start: number; show: string } | undefined;
  for (let i = 0; i < 7 && !next; i++) {
    const d = ((today - 1 + i) % 7) + 1;
    next = toBlocks(slots, d).find((b) => (i > 0 || b.start >= (cur ? cur.end : now.getHours() + 1)) && b.show !== cur?.show);
  }

  const photo = cur?.photo;
  const cutout = cutoutOf(photo);
  const [src, setSrc] = useState<{ uri: string; cut: boolean } | null>(null);
  useEffect(() => {
    if (cutout) setSrc({ uri: cutout, cut: true });
    else if (photo) setSrc({ uri: photo, cut: false });
    else setSrc(null);
  }, [photo]);

  const photoH = Math.min(height * 0.58, width * 1.2);
  const overlap = Math.min(height * 0.16, width * 0.32);
  // ruimte tussen bovenbalk en de pillen, voor albumhoes of logo
  const freeH = photoH - (insets.top + 76) - (overlap + 16);
  const artSize = Math.max(120, Math.min(width * 0.72, freeH));
  const circleSize = Math.max(120, Math.min(width * 0.55, freeH));

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#000' }} contentContainerStyle={{ paddingBottom: 24 }}>
      {/* sfeer-gloed van de foto + gele gloed */}
      <View style={[StyleSheet.absoluteFill, { height: photo ? height * 0.8 : height }]} pointerEvents="none">
        {photo || cover ? (
          <Image
            source={{ uri: (photo || cover) as string }}
            blurRadius={photo ? 60 : 40}
            style={[StyleSheet.absoluteFill, { opacity: photo ? 0.35 : 0.55 }]}
            resizeMode="cover"
          />
        ) : null}
        {photo || !cover ? <View style={[s.yGlow, { left: width * 0.5 - 180, top: photoH * 0.35 - 180 }]} /> : null}
        <LinearGradient colors={['transparent', '#000']} start={{ x: 0, y: 0.4 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
      </View>

      {/* foto van DJ/show bovenaan, onderkant vervaagt naar zwart */}
      <View style={{ width: '100%', height: photoH }}>
        {src ? (
          <Image
            source={{ uri: src.uri }}
            style={StyleSheet.absoluteFill}
            resizeMode={src.cut ? 'contain' : 'cover'}
            onError={() => (src.cut && photo ? setSrc({ uri: photo, cut: false }) : setSrc(null))}
          />
        ) : (
          <View
            style={[
              StyleSheet.absoluteFill,
              { alignItems: 'center', justifyContent: 'center', paddingTop: insets.top + 76, paddingBottom: overlap + 16 },
            ]}
          >
            {cover ? (
              <Image source={{ uri: cover }} style={[s.coverArt, { width: artSize, height: artSize }]} resizeMode="cover" />
            ) : (
              <Image
                source={require('./assets/logo-circle-t.png')}
                style={{ width: circleSize, height: circleSize }}
                resizeMode="contain"
              />
            )}
          </View>
        )}
        {src ? (
          <LinearGradient colors={['transparent', '#000']} start={{ x: 0, y: 0.65 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
        ) : null}
      </View>

      {/* bovenbalk: LIVE NOW + logo */}
      <View style={[s.top, { paddingTop: 14 + insets.top }]}>
        <View style={s.livePill}>
          <View style={[s.liveDot, playing && { opacity: 1 }]} />
          <Text style={s.livePillText}>LIVE NOW</Text>
        </View>
        <Pressable style={s.brand} onPress={() => Linking.openURL(CONFIG.links[0].url)} accessibilityLabel="In Progress Radio website">
          <Image source={require('./assets/logo-circle.png')} style={s.brandIcon} />
        </Pressable>
      </View>

      <View style={[s.content, { marginTop: -overlap }]}>
        {/* play-knop + pillen */}
        <View style={s.onair}>
          <Pressable onPress={onToggle} style={({ pressed }) => [s.toggle, pressed && { transform: [{ scale: 0.96 }] }]} accessibilityLabel={playing ? 'Stop' : 'Play'}>
            {loading ? <ActivityIndicator color="#000" /> : <Text style={s.toggleIcon}>{playing ? '■' : '▶'}</Text>}
          </Pressable>
          <View style={s.pills}>
            <View style={[s.pill, s.pillWhite]}>
              <Text style={s.pillWhiteText}>{(cur?.show || CONFIG.stationName).toUpperCase()}</Text>
            </View>
            <View style={[s.pill, s.pillDark]}>
              <Text style={s.pillDarkText}>
                {cur ? `${DAY_EN[today - 1]} FROM ${hh(cur.start)} TO ${hh(cur.end)}` : 'LIVE RADIO · 24/7'}
              </Text>
            </View>
            {!!cur?.dj && <Text style={s.with}>with {cur.dj}</Text>}
          </View>
        </View>

        {/* nu-speelt kaart */}
        <View style={s.now}>
          <Text style={s.nowLabel}>Live</Text>
          <Image source={cover ? { uri: cover } : photo ? { uri: photo } : require('./assets/logo-circle-t.png')} style={s.nowArt} resizeMode={cover || photo ? 'cover' : 'contain'} />
          <View style={{ flex: 1 }}>
            <Text style={s.nowTitle} numberOfLines={1}>{title.toUpperCase()}</Text>
            <Text style={s.nowArtist} numberOfLines={1}>{artist.toUpperCase()}</Text>
          </View>
        </View>

        <View style={s.row}>
          {next ? (
            <Text style={s.next}>
              <Text style={{ color: MUTE }}>UP NEXT · </Text>
              <Text style={{ color: Y }}>{hh(next.start)} </Text>
              {next.show.toUpperCase()}
            </Text>
          ) : (
            <View />
          )}
          {np.history.length > 0 && (
            <Pressable onPress={() => setShowHistory((v) => !v)} style={s.outlinePill}>
              <Text style={s.outlinePillText}>RECENTLY PLAYED {showHistory ? '⌄' : '›'}</Text>
            </Pressable>
          )}
        </View>

        {showHistory && (
          <View style={s.history}>
            {np.history.slice(0, 10).map((t, i) => (
              <HistoryRow key={i} track={t} first={i === 0} />
            ))}
          </View>
        )}

        <Pressable style={s.web} onPress={() => Linking.openURL(CONFIG.links[0].url)}>
          <Ionicons name="globe-outline" size={22} color="#fff" />
          <Text style={s.webText}>Website</Text>
        </Pressable>
        <Text style={s.status}>{error || (playing ? 'Playing live' : loading ? 'Connecting…' : 'Tap play to listen live')}</Text>
      </View>
    </ScrollView>
  );
}

function HistoryRow({ track, first }: { track: Track; first: boolean }) {
  const art = useArtwork(track.artist, track.title);
  return (
    <View style={[s.histRow, !first && { borderTopWidth: 1, borderTopColor: '#1d1d1d' }]}>
      <Image source={art ? { uri: art } : require('./assets/logo-circle-t.png')} style={s.histArt} />
      <View style={{ flex: 1 }}>
        <Text style={s.histTitle} numberOfLines={1}>{track.title.toUpperCase()}</Text>
        <Text style={s.histArtist} numberOfLines={1}>{track.artist}</Text>
      </View>
    </View>
  );
}

const BLACK_FONT = { fontWeight: '900' as const, fontFamily: undefined };

const s = StyleSheet.create({
  coverArt: { borderRadius: 14, shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 24, shadowOffset: { width: 0, height: 12 } },
  yGlow: { position: 'absolute', width: 360, height: 360, borderRadius: 180, backgroundColor: 'rgba(253,250,7,0.10)' },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  livePill: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: Y, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#000', opacity: 0.6 },
  livePillText: { ...BLACK_FONT, color: '#000', fontSize: 13, letterSpacing: 0.3 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandIcon: { width: 48, height: 48, borderRadius: 24 },
  brandText: { ...BLACK_FONT, color: '#fff', fontSize: 13 },
  content: { paddingHorizontal: 18, gap: 18 },
  onair: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  toggle: { width: 72, height: 72, borderRadius: 36, backgroundColor: Y, alignItems: 'center', justifyContent: 'center' },
  toggleIcon: { fontSize: 28, color: '#000', marginLeft: 3 },
  pills: { flex: 1, alignItems: 'flex-start', gap: 6 },
  pill: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 7, maxWidth: '100%' },
  pillWhite: { backgroundColor: '#fff' },
  pillWhiteText: { ...BLACK_FONT, color: '#000', fontSize: 20, lineHeight: 23 },
  pillDark: { backgroundColor: '#000', borderWidth: 1, borderColor: '#222' },
  pillDarkText: { ...BLACK_FONT, color: '#fff', fontSize: 12 },
  with: { color: Y, fontWeight: '700', fontSize: 13, marginLeft: 4 },
  now: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 18,
    borderWidth: 1.5,
    borderColor: 'rgba(253,250,7,0.75)',
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  nowLabel: { width: 44, textAlign: 'center', fontWeight: '700', fontSize: 14, color: '#fff' },
  nowArt: { width: 50, height: 50, borderRadius: 4 },
  nowTitle: { ...BLACK_FONT, color: '#fff', fontSize: 15 },
  nowArtist: { color: MUTE, fontSize: 12, marginTop: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  next: { ...BLACK_FONT, color: '#fff', fontSize: 12, flexBasis: '100%' },
  outlinePill: { marginLeft: 'auto', borderWidth: 1.5, borderColor: Y, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  outlinePillText: { ...BLACK_FONT, color: Y, fontSize: 11 },
  history: { borderWidth: 1, borderColor: '#222', borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.6)' },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 8 },
  histArt: { width: 44, height: 44, borderRadius: 4 },
  histTitle: { ...BLACK_FONT, color: '#fff', fontSize: 13 },
  histArtist: { color: MUTE, fontSize: 12, marginTop: 2 },
  web: { alignItems: 'center', alignSelf: 'flex-start', gap: 2 },
  webIcon: { color: '#fff', fontSize: 20 },
  webText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  status: { color: MUTE, fontSize: 10 },
});
