import { ConfigService } from '@nestjs/config';
import { canonicalProfile, parseWebCandidates, ScoutProviders } from './scout-provider';
import { ScoutSettingsInput } from './scout.dto';
const settings: ScoutSettingsInput = {provider:'openai',scheduleEnabled:false,scheduleHour:8,category:'football skills',
  minFollowers:2000,maxFollowers:30000,candidateLimit:10,monthlyRunLimit:10,monthlyBudgetCents:500};
const link = 'https://www.instagram.com/creator/';
const candidate = {platform:'instagram',name:'Creator',profileUrl:link,sourceUrl:link,country:'EG',followers:2500,reason:'Football content',relevance:4};

describe('scout provider safety and evidence', () => {
  afterEach(() => jest.restoreAllMocks());
  it('only accepts platform-specific public profile URLs', () => {
    expect(canonicalProfile('instagram','https://instagram.com/Creator/?x=y')).toEqual({url:link,username:'creator'});
    expect(canonicalProfile('instagram','https://instagram.com/p/abc')).toBeNull();
    expect(canonicalProfile('tiktok','https://www.tiktok.com/@Creator/video/1')).toBeNull();
    expect(canonicalProfile('instagram','https://instagram.com.evil.example/creator')).toBeNull();
    expect(canonicalProfile('instagram','https://user:pass@instagram.com/creator')).toBeNull();
    expect(canonicalProfile('youtube','javascript:alert(1)')).toBeNull();
  });
  it('rejects uncited profiles, unrelated sources and out-of-range counts', () => {
    expect(parseWebCandidates([candidate],new Set(),settings)).toEqual([]);
    expect(parseWebCandidates([{...candidate,sourceUrl:'https://example.com/'}],new Set([link]),settings)).toEqual([]);
    expect(parseWebCandidates([{...candidate,followers:40000}],new Set([link]),settings)).toEqual([]);
    expect(parseWebCandidates([{...candidate,country:'US'}],new Set([link]),settings)).toEqual([]);
  });
  it('deduplicates and preserves unknown data', () => {
    const unknown = {...candidate,country:null,followers:null};
    const result = parseWebCandidates([unknown,unknown],new Set([link]),settings);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({country:null,followers:null,username:'creator',sourceUrl:link});
  });
  it('does not make any request unless enabled and configured', async () => {
    const fetch = jest.spyOn(globalThis,'fetch');
    const provider = new ScoutProviders(new ConfigService({MARKETING_OPENAI_API_KEY:'test'}));
    await expect(provider.search(settings)).rejects.toThrow('disabled or not configured');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('uses a bounded Responses request and parses actual web evidence', async () => {
    const fetch = jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({
      status:'completed',output:[{type:'web_search_call',action:{sources:[{url:link}]}},
        {type:'message',content:[{type:'output_text',text:JSON.stringify({candidates:[candidate]})}]}],
      usage:{input_tokens:1000,output_tokens:100}
    })));
    const provider = new ScoutProviders(new ConfigService({MARKETING_SCOUT_ENABLED:'true',MARKETING_OPENAI_API_KEY:'test'}));
    const result = await provider.search(settings);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].aiRelevance).toBe(4);
    expect(result.usage).toEqual({inputTokens:1000,outputTokens:100,toolCalls:1,requests:1});
    const body = JSON.parse(String(fetch.mock.calls[0][1]?.body));
    expect(body).toMatchObject({max_tool_calls:2,max_output_tokens:3000,store:false,text:{format:{strict:true}}});
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('uses two bounded YouTube requests and does not infer geography from region search', async () => {
    const id = 'UC' + 'a'.repeat(22);
    const fetch = jest.spyOn(globalThis,'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({items:[{id:{channelId:id}}]})))
      .mockResolvedValueOnce(new Response(JSON.stringify({items:[{id,snippet:{title:'Football',customUrl:'@creator'},statistics:{subscriberCount:'3000'}}]})));
    const provider = new ScoutProviders(new ConfigService({MARKETING_SCOUT_ENABLED:'true',MARKETING_YOUTUBE_API_KEY:'test'}));
    const result = await provider.search({...settings,provider:'youtube'});
    expect(result.candidates[0]).toMatchObject({platform:'youtube',username:'creator',country:null,followers:3000});
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(String(fetch.mock.calls[0][0])).not.toContain('test');
    expect(fetch.mock.calls[0][1]?.headers).toEqual({'X-Goog-Api-Key':'test'});
  });
});
