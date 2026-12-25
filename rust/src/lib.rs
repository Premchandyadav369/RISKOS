//! RISKOS High-Performance Quantitative Trading Core in Rust
//! Exposes sub-microsecond matching, SIMD European options pricing, convex simplex projection, and Hawkes point processes.
//! Compatible with WebAssembly (WASM) and native C FFI.

pub mod matching_engine;
pub mod black_scholes_simd;
pub mod cvar_optimizer;
pub mod hawkes;
pub mod fix_engine;
pub mod spsc_queue;
pub mod itch50;
pub mod stochastic_vol;
pub mod hs_jamm;
pub mod se_microprice;
pub mod factor_shrink;
pub mod dk_shield;
pub mod prem_alpha;

pub use matching_engine::*;
pub use black_scholes_simd::*;
pub use cvar_optimizer::*;
pub use hawkes::*;
pub use fix_engine::*;
pub use spsc_queue::*;
pub use itch50::*;
pub use stochastic_vol::*;
pub use hs_jamm::*;
pub use se_microprice::*;
pub use factor_shrink::*;
pub use dk_shield::*;
pub use prem_alpha::*;

/// Return semantic version 0x020000 (v2.0.0)
#[no_mangle]
pub extern "C" fn riskos_version() -> u32 {
    0x020000
}

/// Extern "C" Black-Scholes single contract pricing with analytical Greeks
#[no_mangle]
pub extern "C" fn riskos_black_scholes(
    s: f64,
    k: f64,
    t: f64,
    r: f64,
    sigma: f64,
    is_call: i32,
    out_greeks: *mut OptionGreeks,
) -> i32 {
    if out_greeks.is_null() {
        return -1;
    }
    let greeks = price_black_scholes(s, k, t, r, sigma, is_call != 0);
    unsafe {
        *out_greeks = greeks;
    }
    0
}

/// Extern "C" SIMD vectorized batch Black-Scholes options pricer
#[no_mangle]
pub extern "C" fn riskos_batch_black_scholes(
    spots: *const f64,
    strikes: *const f64,
    maturities: *const f64,
    rates: *const f64,
    vols: *const f64,
    is_call: i32,
    count: usize,
    out_prices: *mut f64,
) -> usize {
    if spots.is_null() || strikes.is_null() || maturities.is_null() || rates.is_null() || vols.is_null() || out_prices.is_null() || count == 0 {
        return 0;
    }
    unsafe {
        let s_slice = std::slice::from_raw_parts(spots, count);
        let k_slice = std::slice::from_raw_parts(strikes, count);
        let t_slice = std::slice::from_raw_parts(maturities, count);
        let r_slice = std::slice::from_raw_parts(rates, count);
        let v_slice = std::slice::from_raw_parts(vols, count);
        let out_slice = std::slice::from_raw_parts_mut(out_prices, count);

        batch_price_options(s_slice, k_slice, t_slice, r_slice, v_slice, is_call != 0, out_slice);
    }
    count
}

/// Extern "C" Exact Euclidean Simplex Projection (Wang & Carreira-Perpinan 2013)
#[no_mangle]
pub extern "C" fn riskos_project_simplex(
    v: *const f64,
    n: usize,
    out_w: *mut f64,
) -> i32 {
    if v.is_null() || out_w.is_null() || n == 0 {
        return -1;
    }
    unsafe {
        let v_slice = std::slice::from_raw_parts(v, n);
        let out_slice = std::slice::from_raw_parts_mut(out_w, n);
        project_simplex(v_slice, out_slice);
    }
    0
}

/// Extern "C" Projected Gradient Descent Minimum Variance Portfolio Optimization
#[no_mangle]
pub extern "C" fn riskos_optimize_min_variance(
    cov_matrix: *const f64,
    n: usize,
    max_iter: usize,
    out_w: *mut f64,
) -> f64 {
    if cov_matrix.is_null() || out_w.is_null() || n == 0 {
        return -1.0;
    }
    unsafe {
        let cov_slice = std::slice::from_raw_parts(cov_matrix, n * n);
        let out_slice = std::slice::from_raw_parts_mut(out_w, n);
        optimize_minimum_variance(cov_slice, n, max_iter, out_slice)
    }
}

/// Extern "C" Create Hawkes Point Process instance
#[no_mangle]
pub extern "C" fn riskos_hawkes_create(mu: f64, alpha: f64, beta: f64) -> *mut HawkesProcess {
    let process = Box::new(HawkesProcess::new(mu, alpha, beta));
    Box::into_raw(process)
}

/// Extern "C" Destroy Hawkes Point Process instance
#[no_mangle]
pub extern "C" fn riskos_hawkes_destroy(ptr: *mut HawkesProcess) {
    if !ptr.is_null() {
        unsafe {
            drop(Box::from_raw(ptr));
        }
    }
}

/// Extern "C" Ingest event into Hawkes Process in O(1) time
#[no_mangle]
pub extern "C" fn riskos_hawkes_register_event(ptr: *mut HawkesProcess, t_sec: f64) -> f64 {
    if ptr.is_null() {
        return 0.0;
    }
    unsafe {
        (*ptr).register_event(t_sec)
    }
}

/// Extern "C" Extract Hawkes Metrics
#[no_mangle]
pub extern "C" fn riskos_hawkes_get_metrics(ptr: *const HawkesProcess, out_metrics: *mut HawkesMetrics) -> i32 {
    if ptr.is_null() || out_metrics.is_null() {
        return -1;
    }
    unsafe {
        *out_metrics = (*ptr).get_metrics();
    }
    0
}

/// Extern "C" Create Limit Order Book instance
#[no_mangle]
pub extern "C" fn riskos_book_create() -> *mut LimitOrderBook {
    let book = Box::new(LimitOrderBook::new());
    Box::into_raw(book)
}

/// Extern "C" Destroy Limit Order Book instance
#[no_mangle]
pub extern "C" fn riskos_book_destroy(ptr: *mut LimitOrderBook) {
    if !ptr.is_null() {
        unsafe {
            drop(Box::from_raw(ptr));
        }
    }
}

/// Extern "C" Insert Limit Order with immediate Price-Time matching
#[no_mangle]
pub extern "C" fn riskos_book_insert_limit(
    ptr: *mut LimitOrderBook,
    order_id: u64,
    price_ticks: u32,
    qty: u32,
    side: u32,
    timestamp_ns: u64,
    out_trades: *mut Trade,
    max_trades: usize,
) -> usize {
    if ptr.is_null() {
        return 0;
    }
    let order_side = if side == 1 { OrderSide::Buy } else { OrderSide::Sell };
    let trades = unsafe { (*ptr).insert_limit(order_id, order_side, price_ticks, qty, timestamp_ns) };
    
    let trade_count = trades.len().min(max_trades);
    if !out_trades.is_null() && trade_count > 0 {
        unsafe {
            std::ptr::copy_nonoverlapping(trades.as_ptr(), out_trades, trade_count);
        }
    }
    trades.len()
}

/// Extern "C" Cancel Order
#[no_mangle]
pub extern "C" fn riskos_book_cancel(ptr: *mut LimitOrderBook, order_id: u64) -> i32 {
    if ptr.is_null() {
        return 0;
    }
    unsafe {
        if (*ptr).cancel_order(order_id) { 1 } else { 0 }
    }
}

/// Extern "C" Best Bid
#[no_mangle]
pub extern "C" fn riskos_book_best_bid(ptr: *const LimitOrderBook) -> u32 {
    if ptr.is_null() {
        return 0;
    }
    unsafe {
        (*ptr).best_bid().unwrap_or(0)
    }
}

/// Extern "C" Best Ask
#[no_mangle]
pub extern "C" fn riskos_book_best_ask(ptr: *const LimitOrderBook) -> u32 {
    if ptr.is_null() {
        return 0;
    }
    unsafe {
        (*ptr).best_ask().unwrap_or(0)
    }
}

/// Extern "C" Spread
#[no_mangle]
pub extern "C" fn riskos_book_spread(ptr: *const LimitOrderBook) -> u32 {
    if ptr.is_null() {
        return 0;
    }
    unsafe {
        (*ptr).spread_ticks().unwrap_or(0)
    }
}

/// Extern "C" Hagan SABR Implied Volatility
#[no_mangle]
pub extern "C" fn riskos_sabr_vol(
    f: f64,
    k: f64,
    t: f64,
    alpha: f64,
    beta: f64,
    rho: f64,
    nu: f64,
) -> f64 {
    sabr_implied_volatility(f, k, t, alpha, beta, rho, nu)
}

/// Extern "C" Heston European Call Option Price
#[no_mangle]
pub extern "C" fn riskos_heston_price(
    s0: f64,
    k: f64,
    t: f64,
    r: f64,
    v0: f64,
    kappa: f64,
    theta: f64,
    sigma_v: f64,
    rho: f64,
) -> f64 {
    heston_call_price(s0, k, t, r, v0, kappa, theta, sigma_v, rho)
}

/// Extern "C" P.R.E.M.-Alpha Single-Tick Calculation
#[no_mangle]
pub extern "C" fn riskos_prem_alpha(
    mid_price: f64,
    p_bull: f64,
    p_bear: f64,
    p_chop: f64,
    ofi: f64,
    entropy_lob: f64,
    hawkes_eta: f64,
    inventory: f64,
    out_metrics: *mut PremAlphaMetrics,
) -> i32 {
    if out_metrics.is_null() {
        return -1;
    }
    let engine = PremAlphaEngine::new(PremAlphaParams::default());
    let metrics = engine.evaluate(
        mid_price,
        [p_bull, p_bear, p_chop],
        ofi,
        entropy_lob,
        hawkes_eta,
        inventory,
    );
    unsafe {
        *out_metrics = metrics;
    }
    0
}

// ==========================================================================
// WASM LINEAR MEMORY & HIGH-THROUGHPUT BATCH KERNEL EXPORTS
// ==========================================================================

/// Allocate a contiguous buffer of `len` f64 elements in Rust WASM linear memory
#[no_mangle]
pub extern "C" fn riskos_wasm_alloc_f64(len: usize) -> *mut f64 {
    if len == 0 {
        return std::ptr::null_mut();
    }
    let mut vec = vec![0.0_f64; len];
    let ptr = vec.as_mut_ptr();
    std::mem::forget(vec);
    ptr
}

/// Free a previously allocated f64 buffer from Rust WASM linear memory
#[no_mangle]
pub extern "C" fn riskos_wasm_free_f64(ptr: *mut f64, len: usize) {
    if !ptr.is_null() && len > 0 {
        unsafe {
            let _ = Vec::from_raw_parts(ptr, len, len);
        }
    }
}

/// Scalar Black-Scholes price return (zero-struct-pointer overhead for WASM JS callers)
#[no_mangle]
pub extern "C" fn riskos_black_scholes_price(
    s: f64,
    k: f64,
    t: f64,
    r: f64,
    sigma: f64,
    is_call: i32,
) -> f64 {
    price_black_scholes(s, k, t, r, sigma, is_call != 0).price
}

/// Hawkes recursive intensity benchmark executed entirely inside compiled Rust WASM
#[no_mangle]
pub extern "C" fn riskos_hawkes_benchmark(mu: f64, alpha: f64, beta: f64, events_count: usize) -> f64 {
    let mut h = HawkesProcess::new(mu, alpha, beta);
    let mut t_sec = 0.0;
    for i in 0..events_count {
        t_sec += 0.0001 + ((i % 5) as f64) * 0.00002;
        h.register_event(t_sec);
    }
    h.intensity_at(t_sec)
}

/// Monte Carlo Geometric Brownian Motion option pricer in compiled Rust WASM (Xorshift64 + Box-Muller)
#[no_mangle]
pub extern "C" fn riskos_monte_carlo_gbm(
    spot: f64,
    strike: f64,
    rate: f64,
    vol: f64,
    expiry: f64,
    num_paths: usize,
    is_call: i32,
    seed: u32,
) -> f64 {
    if num_paths == 0 || spot <= 0.0 || strike <= 0.0 || expiry <= 0.0 {
        return 0.0;
    }
    let drift = (rate - 0.5 * vol * vol) * expiry;
    let vol_sqrt_t = vol * expiry.sqrt();
    let discount = (-rate * expiry).exp();
    let two_pi = 2.0 * std::f64::consts::PI;

    let mut rng: u64 = if seed == 0 { 0x9E3779B97F4A7C15 } else { (seed as u64) ^ 0x9E3779B97F4A7C15 };
    let mut next_u01 = || -> f64 {
        rng ^= rng << 13;
        rng ^= rng >> 7;
        rng ^= rng << 17;
        let frac = ((rng >> 11) as f64) * (1.0 / 9007199254740992.0);
        if frac < 1e-12 { 1e-12 } else { frac }
    };

    let mut sum_payoff = 0.0;
    let mut i = 0;
    while i + 1 < num_paths {
        let u1 = next_u01();
        let u2 = next_u01();
        let radius = (-2.0 * u1.ln()).sqrt();
        let theta = two_pi * u2;
        let z0 = radius * theta.cos();
        let z1 = radius * theta.sin();

        let st0 = spot * (drift + vol_sqrt_t * z0).exp();
        let st1 = spot * (drift + vol_sqrt_t * z1).exp();
        if is_call != 0 {
            sum_payoff += (st0 - strike).max(0.0) + (st1 - strike).max(0.0);
        } else {
            sum_payoff += (strike - st0).max(0.0) + (strike - st1).max(0.0);
        }
        i += 2;
    }
    if i < num_paths {
        let u1 = next_u01();
        let u2 = next_u01();
        let z0 = (-2.0 * u1.ln()).sqrt() * (two_pi * u2).cos();
        let st = spot * (drift + vol_sqrt_t * z0).exp();
        if is_call != 0 {
            sum_payoff += (st - strike).max(0.0);
        } else {
            sum_payoff += (strike - st).max(0.0);
        }
    }
    discount * (sum_payoff / (num_paths as f64))
}

/// P.R.E.M.-Alpha batch evaluation executed in compiled Rust WASM (writes alpha_bps to out_alphas)
#[no_mangle]
pub extern "C" fn riskos_prem_alpha_batch(
    mid_prices: *const f64,
    bulls: *const f64,
    bears: *const f64,
    chops: *const f64,
    ofis: *const f64,
    entropies: *const f64,
    etas: *const f64,
    inventories: *const f64,
    count: usize,
    out_alphas: *mut f64,
) -> usize {
    if mid_prices.is_null()
        || bulls.is_null()
        || bears.is_null()
        || chops.is_null()
        || ofis.is_null()
        || entropies.is_null()
        || etas.is_null()
        || inventories.is_null()
        || out_alphas.is_null()
        || count == 0
    {
        return 0;
    }
    let engine = PremAlphaEngine::new(PremAlphaParams::default());
    unsafe {
        let m_s = std::slice::from_raw_parts(mid_prices, count);
        let b_s = std::slice::from_raw_parts(bulls, count);
        let br_s = std::slice::from_raw_parts(bears, count);
        let c_s = std::slice::from_raw_parts(chops, count);
        let o_s = std::slice::from_raw_parts(ofis, count);
        let e_s = std::slice::from_raw_parts(entropies, count);
        let et_s = std::slice::from_raw_parts(etas, count);
        let inv_s = std::slice::from_raw_parts(inventories, count);
        let out_s = std::slice::from_raw_parts_mut(out_alphas, count);
        for i in 0..count {
            out_s[i] = engine
                .evaluate(m_s[i], [b_s[i], br_s[i], c_s[i]], o_s[i], e_s[i], et_s[i], inv_s[i])
                .alpha_bps;
        }
    }
    count
}

/// Columnar vectorized tick aggregation in compiled Rust WASM:
/// Writes [matched_count, avg_spread, sum_volume, max_volume, min_last, max_last] to out_stats (len 6)
#[no_mangle]
pub extern "C" fn riskos_columnar_tick_aggregate(
    bids: *const f64,
    asks: *const f64,
    lasts: *const f64,
    vols: *const f64,
    sides: *const f64,
    count: usize,
    filter_kind: i32, // 0=none, 1=spread>thresh, 2=vol>thresh, 3=side==1(BUY), 4=side==2(SELL)
    filter_thresh: f64,
    out_stats: *mut f64,
) -> usize {
    if bids.is_null() || asks.is_null() || lasts.is_null() || vols.is_null() || sides.is_null() || out_stats.is_null() || count == 0 {
        return 0;
    }
    let mut matched = 0_usize;
    let mut sum_spread = 0.0_f64;
    let mut sum_vol = 0.0_f64;
    let mut max_vol = 0.0_f64;
    let mut min_last = f64::INFINITY;
    let mut max_last = f64::NEG_INFINITY;

    unsafe {
        let b_s = std::slice::from_raw_parts(bids, count);
        let a_s = std::slice::from_raw_parts(asks, count);
        let l_s = std::slice::from_raw_parts(lasts, count);
        let v_s = std::slice::from_raw_parts(vols, count);
        let s_s = std::slice::from_raw_parts(sides, count);
        let out_s = std::slice::from_raw_parts_mut(out_stats, 6);

        for i in 0..count {
            let spread = a_s[i] - b_s[i];
            let vol = v_s[i];
            let side = s_s[i];
            let pass = match filter_kind {
                1 => spread > filter_thresh,
                2 => vol > filter_thresh,
                3 => side == 1.0,
                4 => side == 2.0,
                _ => true,
            };
            if !pass {
                continue;
            }
            matched += 1;
            sum_spread += spread;
            sum_vol += vol;
            if vol > max_vol {
                max_vol = vol;
            }
            let last = l_s[i];
            if last < min_last {
                min_last = last;
            }
            if last > max_last {
                max_last = last;
            }
        }

        out_s[0] = matched as f64;
        out_s[1] = if matched > 0 { sum_spread / (matched as f64) } else { 0.0 };
        out_s[2] = sum_vol;
        out_s[3] = max_vol;
        out_s[4] = if matched > 0 { min_last } else { 0.0 };
        out_s[5] = if matched > 0 { max_last } else { 0.0 };
    }
    matched
}

