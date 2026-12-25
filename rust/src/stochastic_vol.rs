//! RISKOS SABR & Heston Stochastic Volatility Models in Rust
//! Includes Hagan et al. (2002) analytical SABR expansion and Heston semi-analytical pricer.

const EPSILON: f64 = 1e-8;

/// Hagan et al. (2002) SABR Implied Volatility
pub fn sabr_implied_volatility(
    f: f64,
    k: f64,
    t: f64,
    alpha: f64,
    beta: f64,
    rho: f64,
    nu: f64,
) -> f64 {
    if f <= 0.0 || k <= 0.0 || t <= 0.0 || alpha <= 0.0 {
        return alpha;
    }

    // At the money (ATM)
    if (f - k).abs() < EPSILON {
        let f_beta = f.powf(1.0 - beta);
        let term1 = ((1.0 - beta).powi(2) * alpha * alpha) / (24.0 * f_beta * f_beta);
        let term2 = (rho * beta * nu * alpha) / (4.0 * f_beta);
        let term3 = ((2.0 - 3.0 * rho * rho) * nu * nu) / 24.0;
        return (alpha / f_beta) * (1.0 + (term1 + term2 + term3) * t);
    }

    let log_fk = (f / k).ln();
    let fk_beta = (f * k).powf((1.0 - beta) / 2.0);
    let z = (nu / alpha) * fk_beta * log_fk;

    let x_z = if z.abs() < 1e-5 {
        1.0
    } else {
        let sqrt_term = (1.0 - 2.0 * rho * z + z * z).sqrt();
        let num = sqrt_term + z - rho;
        let den = 1.0 - rho;
        if num > 0.0 && den > 0.0 {
            z / (num / den).ln()
        } else {
            1.0
        }
    };

    let denom_gamma = fk_beta
        * (1.0
            + ((1.0 - beta).powi(2) / 24.0) * log_fk * log_fk
            + ((1.0 - beta).powi(4) / 1920.0) * log_fk.powi(4));

    let bracket = 1.0
        + (((1.0 - beta).powi(2) * alpha * alpha) / (24.0 * (f * k).powf(1.0 - beta))
            + (rho * beta * nu * alpha) / (4.0 * fk_beta)
            + ((2.0 - 3.0 * rho * rho) * nu * nu) / 24.0)
            * t;

    (alpha / denom_gamma) * x_z * bracket
}

/// Heston (1993) Little Trap semi-analytical European Call price using full parameters:
/// spot S0, strike K, maturity T, rate r, initial variance V0, mean-reversion kappa,
/// long-run variance theta, vol-of-vol sigma_v, correlation rho.
pub fn heston_call_price(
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
    if s0 <= 0.0 || k <= 0.0 || t <= 0.0 {
        return (s0 - k).max(0.0);
    }

    let sv = sigma_v.max(1e-4);
    let ln_s0 = s0.ln();
    let ln_k = k.ln();

    let eval_char_func = |u_r: f64, u_i: f64| -> (f64, f64) {
        let a_r = kappa + rho * sv * u_i;
        let a_i = -rho * sv * u_r;
        let a2_r = a_r * a_r - a_i * a_i;
        let a2_i = 2.0 * a_r * a_i;

        let b_r = -u_i + u_r * u_r - u_i * u_i;
        let b_i = u_r + 2.0 * u_r * u_i;

        let inside_r = a2_r + sv * sv * b_r;
        let inside_i = a2_i + sv * sv * b_i;

        let mod_v = inside_r.hypot(inside_i);
        let arg = inside_i.atan2(inside_r);
        let sqrt_mod = mod_v.sqrt();
        let d_r = sqrt_mod * (arg * 0.5).cos();
        let d_i = sqrt_mod * (arg * 0.5).sin();

        let num_r = a_r - d_r;
        let num_i = a_i - d_i;
        let den_r = a_r + d_r;
        let den_i = a_i + d_i;
        let den_mod2 = den_r * den_r + den_i * den_i + 1e-15;

        let g_r = (num_r * den_r + num_i * den_i) / den_mod2;
        let g_i = (num_i * den_r - num_r * den_i) / den_mod2;

        let exp_mag = (-d_r * t).exp();
        let exp_r = exp_mag * (-d_i * t).cos();
        let exp_i = exp_mag * (-d_i * t).sin();

        let one_minus_g_exp_r = 1.0 - (g_r * exp_r - g_i * exp_i);
        let one_minus_g_exp_i = -(g_r * exp_i + g_i * exp_r);

        let one_minus_g_r = 1.0 - g_r;
        let one_minus_g_i = -g_i;
        let omg_mod2 = one_minus_g_r * one_minus_g_r + one_minus_g_i * one_minus_g_i + 1e-15;

        let div_r = (one_minus_g_exp_r * one_minus_g_r + one_minus_g_exp_i * one_minus_g_i) / omg_mod2;
        let div_i = (one_minus_g_exp_i * one_minus_g_r - one_minus_g_exp_r * one_minus_g_i) / omg_mod2;
        let log_div_r = div_r.hypot(div_i).max(1e-15).ln();
        let log_div_i = div_i.atan2(div_r);

        let factor = (kappa * theta) / (sv * sv);
        let c_r = r * (-u_i) * t + factor * ((a_r - d_r) * t - 2.0 * log_div_r);
        let c_i = r * u_r * t + factor * ((a_i - d_i) * t - 2.0 * log_div_i);

        let one_minus_exp_r = 1.0 - exp_r;
        let one_minus_exp_i = -exp_i;
        let omge_mod2 = one_minus_g_exp_r * one_minus_g_exp_r + one_minus_g_exp_i * one_minus_g_exp_i + 1e-15;

        let frac_r = (one_minus_exp_r * one_minus_g_exp_r + one_minus_exp_i * one_minus_g_exp_i) / omge_mod2;
        let frac_i = (one_minus_exp_i * one_minus_g_exp_r - one_minus_exp_r * one_minus_g_exp_i) / omge_mod2;

        let dr = (num_r * frac_r - num_i * frac_i) / (sv * sv);
        let di = (num_r * frac_i + num_i * frac_r) / (sv * sv);

        let total_r = (c_r + dr * v0 - u_i * ln_s0).clamp(-60.0, 60.0);
        let total_i = c_i + di * v0 + u_r * ln_s0;

        let e = total_r.exp();
        (e * total_i.cos(), e * total_i.sin())
    };

    let n = 80;
    let du = 0.5;
    let mut sum_p1 = 0.0;
    let mut sum_p2 = 0.0;
    let s0_disc = s0 * (r * t).exp();

    for step in 1..=n {
        let u = step as f64 * du;
        let cos_k = (u * ln_k).cos();
        let sin_k = -(u * ln_k).sin();

        let phi2 = eval_char_func(u, 0.0);
        let prod2_i = phi2.0 * sin_k + phi2.1 * cos_k;
        sum_p2 += (prod2_i / u) * du;

        let phi1 = eval_char_func(u, -1.0);
        let prod1_i = phi1.0 * sin_k + phi1.1 * cos_k;
        sum_p1 += (prod1_i / (u * s0_disc)) * du;
    }

    let p1 = 0.5 + sum_p1 / std::f64::consts::PI;
    let p2 = 0.5 + sum_p2 / std::f64::consts::PI;
    (s0 * p1 - k * (-r * t).exp() * p2).max(0.0)
}
