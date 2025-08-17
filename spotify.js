// Minimal Spotify Web API + Web Playback SDK (PKCE)
const Spotify = (() => {
  const scopes = (window.SPOTIFY_SCOPES || 'streaming user-read-email user-read-private user-modify-playback-state user-read-playback-state');
  const clientId = window.SPOTIFY_CLIENT_ID || '';
  const redirectUri = window.SPOTIFY_REDIRECT_URI || (location.origin + location.pathname);
  let accessToken = null, refreshToken = null, tokenExp = 0;
  let deviceId = null; let player = null;

  async function sha256(buf) { const enc = new TextEncoder(); const data = enc.encode(buf); return crypto.subtle.digest('SHA-256', data); }
  function b64url(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
  async function makeChallenge(v) { const hash = await sha256(v); return b64url(hash); }
  function randStr(len=64) { const arr = new Uint8Array(len); crypto.getRandomValues(arr); return btoa(String.fromCharCode(...arr)).replace(/[^a-zA-Z0-9]/g,'').slice(0,len); }

  function saveTokens(obj) { if (obj.access_token) accessToken = obj.access_token; if (obj.refresh_token) refreshToken = obj.refresh_token || refreshToken; tokenExp = Date.now() + (obj.expires_in || 3600) * 1000 - 60000; localStorage.setItem('sp_tokens', JSON.stringify({accessToken, refreshToken, tokenExp})); }
  function loadTokens() { try { const t = JSON.parse(localStorage.getItem('sp_tokens')||'{}'); accessToken = t.accessToken || null; refreshToken = t.refreshToken || null; tokenExp = t.tokenExp || 0; } catch(e){} }
  async function tokenRequest(body) { const form = new URLSearchParams(body); const r = await fetch('https://accounts.spotify.com/api/token', { method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body: form.toString() }); if (!r.ok) throw new Error('Token request failed'); return r.json(); }

  async function loginWithPKCE() {
    if (!clientId) { alert('Set SPOTIFY_CLIENT_ID in config.js'); throw new Error('Missing client id'); }
    const sp = new URLSearchParams(location.search); const code = sp.get('code'); const storedVerifier = sessionStorage.getItem('sp_code_verifier'); loadTokens();
    if (accessToken && Date.now() < tokenExp) { await ensureSDK(); return; }
    if (refreshToken) { try { const t = await tokenRequest({ grant_type:'refresh_token', refresh_token: refreshToken, client_id: clientId }); saveTokens(t); await ensureSDK(); return; } catch(e){} }
    if (code && storedVerifier) { const t = await tokenRequest({ grant_type:'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, code_verifier: storedVerifier }); saveTokens(t); const u = new URL(location.href); u.searchParams.delete('code'); u.searchParams.delete('state'); history.replaceState({},'',u.toString()); await ensureSDK(); return; }
    const verifier = randStr(64); const challenge = await makeChallenge(verifier); sessionStorage.setItem('sp_code_verifier', verifier);
    const auth = new URL('https://accounts.spotify.com/authorize'); auth.searchParams.set('response_type','code'); auth.searchParams.set('client_id', clientId); auth.searchParams.set('redirect_uri', redirectUri); auth.searchParams.set('code_challenge_method','S256'); auth.searchParams.set('code_challenge', challenge); auth.searchParams.set('scope', scopes); auth.searchParams.set('state', randStr(12));
    location.assign(auth.toString());
  }
  async function ensureToken() { loadTokens(); if (accessToken && Date.now() < tokenExp) return accessToken; if (refreshToken) { const t = await tokenRequest({ grant_type:'refresh_token', refresh_token: refreshToken, client_id: clientId }); saveTokens(t); return accessToken; } throw new Error('No token'); }

  async function ensureSDK() {
    if (player) return player;
    await new Promise(res => { if (window.onSpotifyWebPlaybackSDKReady) return res(); window.onSpotifyWebPlaybackSDKReady = () => res(); });
    const tok = await ensureToken();
    player = new Spotify.Player({ name: 'Bike Coach', getOAuthToken: cb => cb(tok), volume: 1.0 });
    player.addListener('ready', ({ device_id }) => { deviceId = device_id; });
    player.addListener('initialization_error', ({message})=>console.error(message));
    player.addListener('authentication_error', ({message})=>console.error(message));
    player.addListener('account_error', ({message})=>console.error(message));
    await player.connect();
    return player;
  }
  function getPlayer(){ return player; }
  function ready(){ return !!player; }
  async function ensureDevice() { await ensureSDK(); const tok = await ensureToken(); await fetch('https://api.spotify.com/v1/me/player', { method:'PUT', headers: {'Authorization':'Bearer '+tok, 'Content-Type':'application/json'}, body: JSON.stringify({ device_ids: [deviceId], play: true }) }); }
  function parseContext(str) { if (!str) return null; try { const u = new URL(str); const parts = u.pathname.split('/').filter(Boolean); if (parts[0]==='playlist' || parts[0]==='album' || parts[0]==='artist') { return { context_uri: `spotify:${parts[0]}:${parts[1]}` }; } if (parts[0]==='track') { return { uris: [`spotify:track:${parts[1]}`] }; } } catch(e){} if (str.startsWith('spotify:')) { if (str.includes(':track:')) return { uris: [str] }; return { context_uri: str }; } return null; }
  async function autoPlay(input) { const tok = await ensureToken(); const body = parseContext(input) || {}; await fetch('https://api.spotify.com/v1/me/player/play?device_id='+encodeURIComponent(deviceId), { method:'PUT', headers: {'Authorization':'Bearer '+tok, 'Content-Type':'application/json'}, body: JSON.stringify(body) }); }
  async function pause() { const tok = await ensureToken(); await fetch('https://api.spotify.com/v1/me/player/pause', { method:'PUT', headers:{'Authorization':'Bearer '+tok} }); }
  return { loginWithPKCE, ensureDevice, autoPlay, pause, getPlayer, ready };
})();