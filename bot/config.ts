// Joshim's Discord identity and styling.
//
// The token is a secret and is NOT kept here. It is read from the environment at
// startup, with no fallback: a hardcoded token ends up in build caches, in any
// future git history, and in anything that greps the tree, and rotating it then
// means editing code. Set DISCORD_BOT_TOKEN before `npm run bot` -- see
// .env.example. The client ID is public (it is in every invite URL), so it stays.

/** Read a required secret, failing loudly rather than starting half-configured. */
function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `${name} is not set. Joshim needs it to log in to Discord.\n` +
        `  PowerShell:  $env:${name} = "<token>"; npm run bot\n` +
        `  Get a token: https://discord.com/developers/applications -> your app -> Bot -> Reset Token`
    );
  }
  return value;
}

export const BOT_CONFIG = {
  /** Secret. Never commit a value here; see requireEnv above. */
  get token(): string {
    return requireEnv('DISCORD_BOT_TOKEN');
  },
  clientId: '1563390264066973706',
  premiumChannelName: 'warframe-premium',
  botName: 'Joshim',
  title: 'The Bishumaik Trader',
  avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png', // Fallback or local
  colors: {
    gold: 0xD4AF37,
    voidTeal: 0x00E5FF,
    rareGold: 0xF3C951,
    silver: 0xB0BEC5,
    bronze: 0xCD7F32,
    rivenPurple: 0xA855F7,
    successGreen: 0x10B981,
    alertRed: 0xEF4444
  }
};
