// Shared Supabase access for the Inicio Financial pages.
// supabase-js is loaded as a UMD script before this module (window.supabase).

import { config } from './config.js';

export function isConfigured() {
  const { supabaseUrl: url, supabaseAnonKey: key } = config;
  return typeof url === 'string' && url.startsWith('https://') && !url.includes('YOUR-')
    && typeof key === 'string' && key.length > 20 && !key.startsWith('YOUR-');
}

let client = null;

export function getClient() {
  if (!isConfigured() || !window.supabase) return null;
  if (!client) {
    client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  return client;
}

export async function getSession() {
  const sb = getClient();
  if (!sb) return null;
  const { data, error } = await sb.auth.getSession();
  if (error) return null;
  return data.session;
}

export async function signOut() {
  const sb = getClient();
  if (sb) await sb.auth.signOut();
}
