export type ReferralChannel = 'ai' | 'paid' | 'email' | 'social' | 'campaign' | 'search' | 'referral' | 'direct';

export interface ReferralInput {
  referrerHost?: string;
  referrer?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  siteHost?: string;
}

export interface ReferralClassification {
  channel: ReferralChannel;
  aiPlatform: string | null;
  source: string;
  medium: string;
  campaign: string;
  referrerHost: string;
}

export interface AttributionSession {
  referrer_host?: string | null;
  landing_path?: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  referral_channel?: string | null;
  ai_platform?: string | null;
}

export interface LeadAttributionFields {
  source: string;
  medium: string;
  campaign: string;
  referrer: string;
  landingPath: string;
}

const AI_HOSTS: { domain: string; platform: string }[] = [
  { domain: 'chatgpt.com', platform: 'chatgpt' },
  { domain: 'chat.openai.com', platform: 'chatgpt' },
  { domain: 'perplexity.ai', platform: 'perplexity' },
  { domain: 'claude.ai', platform: 'claude' },
  { domain: 'gemini.google.com', platform: 'gemini' },
  { domain: 'bard.google.com', platform: 'gemini' },
  { domain: 'copilot.microsoft.com', platform: 'copilot' },
  { domain: 'copilot.com', platform: 'copilot' },
  { domain: 'grok.com', platform: 'grok' },
  { domain: 'chat.x.com', platform: 'grok' },
  { domain: 'x.ai', platform: 'grok' },
  { domain: 'meta.ai', platform: 'meta-ai' },
  { domain: 'deepseek.com', platform: 'deepseek' },
  { domain: 'poe.com', platform: 'poe' },
  { domain: 'you.com', platform: 'you' },
  { domain: 'mistral.ai', platform: 'mistral' },
  { domain: 'chat.mistral.ai', platform: 'mistral' },
  { domain: 'kimi.moonshot.cn', platform: 'kimi' },
];

const AI_SOURCE_ALIASES: Record<string, string> = {
  chatgpt: 'chatgpt',
  'chat-gpt': 'chatgpt',
  'chat gpt': 'chatgpt',
  openai: 'chatgpt',
  'openai.com': 'chatgpt',
  perplexity: 'perplexity',
  'perplexity.ai': 'perplexity',
  claude: 'claude',
  'claude.ai': 'claude',
  anthropic: 'claude',
  gemini: 'gemini',
  bard: 'gemini',
  'google gemini': 'gemini',
  copilot: 'copilot',
  'bing chat': 'copilot',
  'microsoft copilot': 'copilot',
  grok: 'grok',
  deepseek: 'deepseek',
  poe: 'poe',
  'meta ai': 'meta-ai',
  'meta-ai': 'meta-ai',
  you: 'you',
  mistral: 'mistral',
  kimi: 'kimi',
};

const SEARCH_HOSTS = [
  'google.com',
  'google.co.uk',
  'google.de',
  'google.es',
  'google.fr',
  'bing.com',
  'search.yahoo.com',
  'yahoo.com',
  'duckduckgo.com',
  'yandex.com',
  'yandex.ru',
  'baidu.com',
  'ecosia.org',
  'brave.com',
  'search.brave.com',
  'qwant.com',
];

const AI_MEDIUM_RE = /(ai_referral|^ai$|^llm$|ai_search|ai-assistant|genai)/i;

function normalizeHost(value: string | undefined): string {
  const raw = (value || '').trim().toLowerCase();
  if (!raw) return '';
  const candidate = raw.includes('://') ? raw : `https://${raw}`;
  try {
    return new URL(candidate).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return raw.split('/')[0].replace(/^www\./, '');
  }
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function findAiPlatform(host: string): string | null {
  if (!host) return null;
  const match = AI_HOSTS.find((entry) => hostMatches(host, entry.domain));
  return match ? match.platform : null;
}

function aiPlatformFromSource(source: string): string | null {
  const normalized = source.trim().toLowerCase();
  if (!normalized) return null;
  if (AI_SOURCE_ALIASES[normalized]) return AI_SOURCE_ALIASES[normalized];
  return findAiPlatform(normalizeHost(normalized));
}

export function classifyReferral(input: ReferralInput): ReferralClassification {
  const siteHost = normalizeHost(input.siteHost || 'felizbay.com');
  const rawReferrerHost = normalizeHost(input.referrerHost || input.referrer);
  const referrerHost = siteHost && hostMatches(rawReferrerHost, siteHost) ? '' : rawReferrerHost;
  const utmSource = (input.utmSource || '').trim();
  const utmMedium = (input.utmMedium || '').trim();
  const campaign = (input.utmCampaign || '').trim();

  const ofHost = referrerHost ? findAiPlatform(referrerHost) : null;
  const ofSource = utmSource ? aiPlatformFromSource(utmSource) : null;
  const mediumSignalsAi = AI_MEDIUM_RE.test(utmMedium);
  const aiPlatform = ofHost || ofSource || (mediumSignalsAi && utmSource ? utmSource.toLowerCase() : mediumSignalsAi ? 'ai_assistant' : null);

  if (aiPlatform) {
    return {
      channel: 'ai',
      aiPlatform,
      source: aiPlatform,
      medium: 'ai_referral',
      campaign,
      referrerHost,
    };
  }

  if (utmSource || utmMedium) {
    const mediumLower = utmMedium.toLowerCase();
    const channel: ReferralChannel = /cpc|paid|ppc|display|paid_social/.test(mediumLower)
      ? 'paid'
      : /email/.test(mediumLower)
        ? 'email'
        : /social/.test(mediumLower)
          ? 'social'
          : 'campaign';
    return {
      channel,
      aiPlatform: null,
      source: utmSource || utmMedium || referrerHost,
      medium: utmMedium || 'campaign',
      campaign,
      referrerHost,
    };
  }

  if (referrerHost) {
    const isSearch = SEARCH_HOSTS.some((domain) => hostMatches(referrerHost, domain));
    return {
      channel: isSearch ? 'search' : 'referral',
      aiPlatform: null,
      source: referrerHost,
      medium: isSearch ? 'organic' : 'referral',
      campaign,
      referrerHost,
    };
  }

  return {
    channel: 'direct',
    aiPlatform: null,
    source: '',
    medium: '',
    campaign,
    referrerHost: '',
  };
}

export function applySessionAttribution(
  fields: LeadAttributionFields,
  session: AttributionSession | null | undefined,
  siteHost?: string
): LeadAttributionFields {
  if (!session) return fields;
  const classification = classifyReferral({
    referrerHost: session.referrer_host || '',
    utmSource: session.utm_source || '',
    utmMedium: session.utm_medium || '',
    utmCampaign: session.utm_campaign || '',
    siteHost,
  });
  const aiPlatform = (session.ai_platform || '').trim() || classification.aiPlatform || '';
  const source = fields.source || aiPlatform || classification.source || session.referrer_host || '';
  const medium =
    fields.medium ||
    (aiPlatform ? 'ai_referral' : classification.medium || session.utm_medium || classification.channel);
  const campaign = fields.campaign || session.utm_campaign || '';
  const referrer = fields.referrer || session.referrer_host || '';
  const landingPath = fields.landingPath || session.landing_path || '';
  return { source, medium, campaign, referrer, landingPath };
}
