// Inicio Financial — client portal settings.
//
// Paste your Supabase project's URL and *anon* (public) key below:
// Supabase dashboard → Project Settings → API.
//
// The anon key is designed to be public. What protects client data is
// Row Level Security, set up by the migrations in supabase/migrations/:
// each signed-in user can only ever read their own profile and transactions.
//
// NEVER paste the service_role key here — it bypasses Row Level Security.

export const config = {
  supabaseUrl: 'https://cjcuprsttltxeecehztg.supabase.co',
  supabaseAnonKey: 'sb_publishable_v7yZ4dAgGUOWc-Nt75Xw8Q_Bt2vYtiB',

  // Show "View the demo with sample data" (no sign-in, nothing from Supabase).
  allowPreview: true,

  // Where "request access" points people without an account.
  requestAccessUrl: 'https://www.linkedin.com/in/amannguillaume/',

  // Annual risk-free rate used for the Sharpe ratio.
  riskFreeRate: 0.02,

  // fund_nav.benchmark: iShares Core MSCI World in EUR (AlgoTrading store.BENCHMARK).
  benchmarkLabel: 'MSCI World',
  currency: 'EUR',
  locale: 'en-GB',
};
