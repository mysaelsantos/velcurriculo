import keys from './publicPortalSettingKeys.json' with { type: 'json' };

const publicKeys = new Set<string>(keys);
const sections = 'loading|hero|booking|navbar|footer|extras|pwa|review|referral|announcement|feed';
const duplicate = new RegExp(`^(${sections})_[1-9][0-9]{0,5}\\.`);
const visibility = new RegExp(`^sections\\.(${sections})(?:_[1-9][0-9]{0,5})?_visible$`);

/** Only settings deliberately consumed by the public UI may cross this boundary. */
export function isPublicPortalSetting(key: unknown): key is string {
  return typeof key === 'string' && key.length <= 120 &&
    (publicKeys.has(key) || visibility.test(key) || publicKeys.has(key.replace(duplicate, '$1.')));
}
