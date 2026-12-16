// =====================================================================
//  IN PROGRESS RADIO – INSTELLINGEN
//  Overgenomen uit je mobiele site (app-v2-test, V2.8).
// =====================================================================

export const CONFIG = {
  stationName: 'In Progress Radio',
  slogan: 'Your Electronic Music Station',

  // Stream (Streampakket / Centova)
  streamUrl: 'https://caster05.streampakket.com/proxy/8922/stream',
  // Reserve (Mandelahost / Broadcaster) – de app schakelt hier automatisch naartoe als de hoofdstream wegvalt
  backupStreamUrl: 'https://nelson.mandelahost.com/proxy/mdvvgalq/ipr-test.mp3',

  // Map op je website met de PHP-feeds (now-playing.php, schedule-feed.php, podcast-feed.php).
  // TIP: zet deze feeds later in een vaste map (bijv. /app-api/) en pas dit aan.
  apiBase: 'https://inprogressradio.com/app-v2-test/',

  // Logo voor het vergrendelscherm en als er geen showfoto is
  artworkUrl: 'https://inprogressradio.com/app-v2-test/station-logo.jpg',
  // Klein icoon rechtsboven (zelfde als radio-app)
  iconUrl: 'https://inprogressradio.com/radio-app/icons/icon-192.png',
  // Uitgeknipte DJ-foto's (_cutout.png) worden alleen op dit domein geprobeerd
  siteOrigin: 'https://inprogressradio.com/',

  links: [
    { label: 'Website', url: 'https://inprogressradio.com/' },
    { label: 'Apple Podcasts', url: 'https://podcasts.apple.com/us/podcast/in-progress-radio/id1633780558' },
    { label: 'Instagram', url: 'https://www.instagram.com/inprogressradio/' },
    { label: 'TikTok', url: 'https://www.tiktok.com/@inprogressradio' },
  ],
};
