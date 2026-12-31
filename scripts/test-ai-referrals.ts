import assert from 'node:assert/strict';
import { applySessionAttribution, classifyReferral } from '../workers/shared/referral';

function main(): void {
  const chatgpt = classifyReferral({ referrerHost: 'chatgpt.com' });
  assert.equal(chatgpt.channel, 'ai');
  assert.equal(chatgpt.aiPlatform, 'chatgpt');
  assert.equal(chatgpt.source, 'chatgpt');
  assert.equal(chatgpt.medium, 'ai_referral');

  const perplexity = classifyReferral({ referrer: 'https://www.perplexity.ai/search/abc' });
  assert.equal(perplexity.channel, 'ai');
  assert.equal(perplexity.aiPlatform, 'perplexity');
  assert.equal(perplexity.medium, 'ai_referral');

  const claudeUtm = classifyReferral({ utmSource: 'claude', utmMedium: 'referral' });
  assert.equal(claudeUtm.channel, 'ai');
  assert.equal(claudeUtm.aiPlatform, 'claude');
  assert.equal(claudeUtm.medium, 'ai_referral');

  assert.equal(classifyReferral({ referrerHost: 'gemini.google.com' }).aiPlatform, 'gemini');
  assert.equal(classifyReferral({ referrerHost: 'copilot.microsoft.com' }).aiPlatform, 'copilot');
  assert.equal(classifyReferral({ referrerHost: 'meta.ai' }).aiPlatform, 'meta-ai');
  assert.equal(classifyReferral({ referrerHost: 'chat.x.com' }).aiPlatform, 'grok');
  assert.equal(classifyReferral({ utmMedium: 'ai_referral', utmSource: 'someai' }).aiPlatform, 'someai');
  assert.equal(classifyReferral({ utmMedium: 'ai' }).aiPlatform, 'ai_assistant');

  const sameSite = classifyReferral({
    referrerHost: 'https://www.felizbay.com/about/',
    siteHost: 'https://felizbay.com',
  });
  assert.equal(sameSite.channel, 'direct');
  assert.equal(sameSite.aiPlatform, null);
  assert.equal(sameSite.referrerHost, '');

  const search = classifyReferral({ referrerHost: 'www.google.com' });
  assert.equal(search.channel, 'search');
  assert.equal(search.source, 'google.com');
  assert.equal(search.medium, 'organic');

  const paid = classifyReferral({ utmSource: 'google', utmMedium: 'cpc', utmCampaign: 'summer' });
  assert.equal(paid.channel, 'paid');
  assert.equal(paid.source, 'google');
  assert.equal(paid.medium, 'cpc');
  assert.equal(paid.campaign, 'summer');

  const email = classifyReferral({ utmSource: 'newsletter', utmMedium: 'email' });
  assert.equal(email.channel, 'email');

  const fromSession = applySessionAttribution(
    { source: '', medium: '', campaign: '', referrer: '', landingPath: '' },
    {
      referrer_host: 'chatgpt.com',
      landing_path: '/products/round-blue-drop-stitch-pool/',
      utm_source: '',
      utm_medium: '',
      utm_campaign: '',
      referral_channel: 'ai',
      ai_platform: 'chatgpt',
    }
  );
  assert.equal(fromSession.source, 'chatgpt');
  assert.equal(fromSession.medium, 'ai_referral');
  assert.equal(fromSession.referrer, 'chatgpt.com');
  assert.equal(fromSession.landingPath, '/products/round-blue-drop-stitch-pool/');

  const legacySession = applySessionAttribution(
    { source: '', medium: '', campaign: '', referrer: '', landingPath: '' },
    { referrer_host: 'perplexity.ai', landing_path: '/guides/', utm_source: '', utm_medium: '', utm_campaign: '' }
  );
  assert.equal(legacySession.source, 'perplexity');
  assert.equal(legacySession.medium, 'ai_referral');

  const explicitRetained = applySessionAttribution(
    { source: 'sales-referral', medium: '', campaign: '', referrer: '', landingPath: '' },
    { ai_platform: 'claude', referrer_host: 'claude.ai' }
  );
  assert.equal(explicitRetained.source, 'sales-referral');
  assert.equal(explicitRetained.medium, 'ai_referral');

  const directSession = applySessionAttribution(
    { source: '', medium: '', campaign: '', referrer: '', landingPath: '' },
    { referrer_host: '', landing_path: '/', utm_source: '', utm_medium: '', utm_campaign: '' }
  );
  assert.equal(directSession.medium, 'direct');
  assert.equal(directSession.source, '');

  console.log(
    `[ai-referrals] OK — ${[chatgpt, perplexity, claudeUtm, search, paid, email].length} classification cases + lead/session attribution`
  );
}

main();
