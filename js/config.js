/* Krocco Pinball by Ogbe — online high score config.
 * cloudUrl: public MantleDB JSON document holding the global boards (all-time / week / today are
 * filtered from timestamps) together with each player's X handle and tiny Krocco thumbnail.
 * No sign-in, no keys. If it can't be reached, scores stay on the player's device.
 * Optional LootLocker boards (kp_scores / kp_weekly / kp_daily) can be enabled by filling lootlocker below. */
window.KP_CONFIG = {
  cloudUrl: 'https://mantledb.sh/v2/ogbe-krocco-pinball-7f3a/scores',
  timeoutMs: 9000,
  lootlockerDomain: '',
  gameKey: '',
  gameVersion: '1.0',
  boards: null,
};
