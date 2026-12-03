/**
 * RISKOS — Universal Institutional Supabase Auth & Notification Controller (authModal.js)
 * Manages login/signup modal, phone/email alert preferences, cloud sync, and notification drawer.
 */

((root) => {
  'use strict';

  class AuthModalController {
    constructor() {
      this.activeTab = 'signin';
      this.supabase = root.RISKOS_Supabase || null;
      this.inbox = [];

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.init());
      } else {
        this.init();
      }
    }

    init() {
      this.supabase = root.RISKOS_Supabase || null;
      this._injectModalMarkup();
      this._bindHeaderTriggers();
      this._bindModalEvents();
      this._bindRealtimeEvents();
      this._updateAuthStatus();
      this._renderNotifications();
    }

    // ── 1. DOM Markup Injection ─────────────────────────────────────────────
    _injectModalMarkup() {
      if (document.getElementById('riskosAuthModalOverlay')) return;

      const modalHtml = `
        <!-- Supabase Institutional Auth Modal -->
        <div class="auth-modal-overlay" id="riskosAuthModalOverlay">
          <div class="auth-modal-dialog" role="dialog" aria-modal="true">
            <div class="auth-modal-header">
              <div class="auth-modal-title">
                <i class="fa-solid fa-shield-halved text-cyan"></i>
                <span>RISKOS CLOUD &bull; SUPABASE ENTERPRISE</span>
              </div>
              <button class="auth-modal-close-btn" id="authModalCloseBtn" aria-label="Close modal">&times;</button>
            </div>

            <!-- Modal Tab Bar -->
            <div class="auth-modal-tabs">
              <button class="auth-tab-btn active" data-tab="signin">Sign In</button>
              <button class="auth-tab-btn" data-tab="signup">Sign Up</button>
              <button class="auth-tab-btn" data-tab="notifs">Alerts &amp; Notifications</button>
              <button class="auth-tab-btn" data-tab="cloud">Cloud Sync</button>
            </div>

            <!-- Tab 1: Sign In -->
            <div class="auth-tab-pane active" id="authPaneSignIn">
              <form id="formSignIn">
                <div class="auth-form-group">
                  <label class="auth-label">Institutional Email</label>
                  <input type="email" class="auth-input" id="signInEmail" placeholder="trader@hedgefund.com" required autocomplete="email">
                </div>
                <div class="auth-form-group">
                  <label class="auth-label">Password</label>
                  <input type="password" class="auth-input" id="signInPassword" placeholder="••••••••••••" required autocomplete="current-password">
                </div>
                <button type="submit" class="auth-submit-btn" id="btnSubmitSignIn">
                  <i class="fa-solid fa-arrow-right-to-bracket"></i>
                  <span>Sign In to Terminal Cloud</span>
                </button>
                <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--auth-border);">
                  <div style="font-size:0.68rem; color:var(--auth-text-muted); text-transform:uppercase; letter-spacing:0.05em; margin-bottom:7px; text-align:center;">1-Click Instant Sandbox Access</div>
                  <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" class="btn-subtle-pill auth-quick-demo-btn" data-email="pm@riskos.internal" data-name="Alexander Vance" data-role="Portfolio Manager" style="flex:1; justify-content:center; font-size:0.7rem;">PM Desk</button>
                    <button type="button" class="btn-subtle-pill auth-quick-demo-btn" data-email="quant@riskos.internal" data-name="Elena Rostova" data-role="Quant Researcher" style="flex:1; justify-content:center; font-size:0.7rem;">Quant Lab</button>
                    <button type="button" class="btn-subtle-pill auth-quick-demo-btn" data-email="guest@riskos.internal" data-name="Guest Trader" data-role="Guest Analyst" style="flex:1; justify-content:center; font-size:0.7rem;">Guest</button>
                  </div>
                </div>
                <div style="text-align:center; margin-top:10px; display:flex; justify-content:center; gap:14px; flex-wrap:wrap;">
                  <button type="button" id="btnSendMagicLink" style="background:none; border:none; color:var(--auth-accent-cyan); font-size:0.74rem; cursor:pointer; text-decoration:underline;">
                    Send Magic Link
                  </button>
                  <a href="login.html?prompt=reauth" style="color:var(--auth-text-muted); font-size:0.72rem; text-decoration:none;">
                    Full Login Page &rarr;
                  </a>
                  <a href="signup.html" style="color:var(--auth-text-muted); font-size:0.72rem; text-decoration:none;">
                    Onboarding &rarr;
                  </a>
                </div>
                <div class="auth-status-msg" id="signInStatusMsg"></div>
              </form>
            </div>

            <!-- Tab 2: Sign Up -->
            <div class="auth-tab-pane" id="authPaneSignUp">
              <form id="formSignUp">
                <div class="auth-form-group">
                  <label class="auth-label">Full Name</label>
                  <input type="text" class="auth-input" id="signUpFullName" placeholder="Alexander Hamilton" autocomplete="name">
                </div>
                <div class="auth-form-group">
                  <label class="auth-label">Institutional Email</label>
                  <input type="email" class="auth-input" id="signUpEmail" placeholder="analyst@riskos.com" required autocomplete="email">
                </div>
                <div class="auth-form-group">
                  <label class="auth-label">Phone Number (For SMS / Phone Alerts)</label>
                  <input type="tel" class="auth-input" id="signUpPhone" placeholder="+91 98765 43210" autocomplete="tel">
                </div>
                <div class="auth-form-group">
                  <label class="auth-label">Password (Min 8 Characters)</label>
                  <input type="password" class="auth-input" id="signUpPassword" minlength="8" placeholder="••••••••••••" required autocomplete="new-password">
                </div>
                <button type="submit" class="auth-submit-btn" id="btnSubmitSignUp">
                  <i class="fa-solid fa-user-plus"></i>
                  <span>Create Cloud Account</span>
                </button>
                <div style="text-align:center; margin-top:10px;">
                  <a href="signup.html" style="color:var(--auth-accent-cyan); font-size:0.72rem; text-decoration:none;">
                    Experience Full Dedicated Onboarding &rarr;
                  </a>
                </div>
                <div class="auth-status-msg" id="signUpStatusMsg"></div>
              </form>
            </div>

            <!-- Tab 3: Alerts & Notification Preferences -->
            <div class="auth-tab-pane" id="authPaneNotifs">
              <div style="font-size:0.78rem; color:var(--auth-text-muted); margin-bottom:14px;">
                Configure real-time event dispatching for critical market catalysts, barrier breaches, and trade fills.
              </div>

              <div class="notif-toggle-row">
                <div class="notif-toggle-info">
                  <span class="notif-toggle-title"><i class="fa-solid fa-envelope text-cyan" style="margin-right:6px;"></i> Email Notifications</span>
                  <span class="notif-toggle-desc">Send immediate email digests for critical portfolio events</span>
                </div>
                <label class="notif-switch">
                  <input type="checkbox" id="toggleNotifyEmail" checked>
                  <span class="notif-slider"></span>
                </label>
              </div>

              <div class="notif-toggle-row">
                <div class="notif-toggle-info">
                  <span class="notif-toggle-title"><i class="fa-solid fa-phone text-emerald" style="margin-right:6px;"></i> Phone / SMS Alerts</span>
                  <span class="notif-toggle-desc">Send urgent SMS alerts for severe VaR barrier breaches</span>
                </div>
                <label class="notif-switch">
                  <input type="checkbox" id="toggleNotifyPhone" checked>
                  <span class="notif-slider"></span>
                </label>
              </div>

              <div class="notif-toggle-row">
                <div class="notif-toggle-info">
                  <span class="notif-toggle-title">High-Materiality News (&ge; 80/100)</span>
                  <span class="notif-toggle-desc">Instant notification on Alpha Vantage earnings &amp; macro catalysts</span>
                </div>
                <label class="notif-switch">
                  <input type="checkbox" id="toggleNotifyNews" checked>
                  <span class="notif-slider"></span>
                </label>
              </div>

              <div class="notif-toggle-row">
                <div class="notif-toggle-info">
                  <span class="notif-toggle-title">Portfolio VaR Barrier Breach</span>
                  <span class="notif-toggle-desc">Trigger alert if portfolio intraday loss exceeds daily VaR</span>
                </div>
                <label class="notif-switch">
                  <input type="checkbox" id="toggleNotifyVar" checked>
                  <span class="notif-slider"></span>
                </label>
              </div>

              <div class="notif-toggle-row">
                <div class="notif-toggle-info">
                  <span class="notif-toggle-title">Order Fills &amp; Bot Executions</span>
                  <span class="notif-toggle-desc">Receive confirmation when paper trades or fleet bots fill</span>
                </div>
                <label class="notif-switch">
                  <input type="checkbox" id="toggleNotifyFills" checked>
                  <span class="notif-slider"></span>
                </label>
              </div>

              <div class="auth-form-group" style="margin-top:14px;">
                <label class="auth-label">Primary SMS Phone Number</label>
                <input type="tel" class="auth-input" id="profilePhoneNumber" placeholder="+91 98765 43210">
              </div>

              <button class="auth-submit-btn" id="btnSaveNotifPreferences">
                <i class="fa-solid fa-floppy-disk"></i>
                <span>Save Notification Preferences</span>
              </button>
              <div class="auth-status-msg" id="notifStatusMsg"></div>
            </div>

            <!-- Tab 4: Cloud Sync & Settings -->
            <div class="auth-tab-pane" id="authPaneCloud">
              <div style="background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.06); border-radius:8px; padding:12px; margin-bottom:16px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                  <span style="font-size:0.75rem; color:var(--auth-text-muted); text-transform:uppercase; font-weight:700;">Connection Status:</span>
                  <span id="cloudStatusBadge" style="font-family:var(--auth-font-mono); font-size:0.75rem; font-weight:800; color:var(--auth-accent-emerald);">
                    🟢 CONNECTED TO SUPABASE
                  </span>
                </div>
                <div style="font-family:var(--auth-font-mono); font-size:0.7rem; color:var(--auth-text-muted); word-break:break-all;">
                  URL: <span id="cloudProjectUrlDisplay" style="color:#fff;">https://wqqncnoqwoojmxdwvhai.supabase.co</span>
                </div>
              </div>

              <div style="display:flex; gap:8px; margin-bottom:14px;">
                <button class="auth-submit-btn" id="btnTriggerCloudSync" style="flex:1; margin-bottom:0;">
                  <i class="fa-solid fa-cloud-arrow-up"></i>
                  <span>Sync Data to Cloud</span>
                </button>
                <button type="button" class="btn-subtle-pill" id="btnAuthSignOut" style="border-color:rgba(244,63,94,0.4); color:#fb7185; padding:8px 14px; font-weight:700; display:none;">
                  <i class="fa-solid fa-right-from-bracket"></i> Sign Out
                </button>
              </div>
              <div class="auth-status-msg" id="syncStatusMsg"></div>

              <div style="margin-top:16px; border-top:1px solid var(--auth-border); padding-top:14px;">
                <span class="auth-label" style="margin-bottom:10px;">Custom Connection Override (Optional)</span>
                <div class="auth-form-group">
                  <input type="text" class="auth-input" id="customSupabaseUrl" placeholder="https://your-project.supabase.co">
                </div>
                <div class="auth-form-group">
                  <input type="password" class="auth-input" id="customSupabaseAnonKey" placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6...">
                </div>
                <div style="display:flex; gap:8px;">
                  <button type="button" class="btn-subtle-pill" id="btnSaveCustomConfig" style="flex:1; justify-content:center;">Apply Override</button>
                  <button type="button" class="btn-subtle-pill" id="btnResetConfig" style="flex:1; justify-content:center;">Reset Defaults</button>
                </div>
              </div>
            </div>

          </div>
        </div>

        <!-- Notifications Slide-out Drawer -->
        <div class="notif-drawer-overlay" id="riskosNotifDrawerOverlay">
          <div class="notif-drawer-header">
            <div style="font-weight:700; font-size:0.85rem; color:#fff; display:flex; align-items:center; gap:6px;">
              <i class="fa-solid fa-bell text-cyan"></i>
              <span>RISKOS Notification Center</span>
            </div>
            <button id="closeNotifDrawerBtn" style="background:none; border:none; color:var(--auth-text-muted); cursor:pointer; font-size:1.1rem;">&times;</button>
          </div>
          <div class="notif-drawer-list" id="notifDrawerList">
            <!-- Dynamically populated -->
          </div>
          <div style="padding:10px 14px; border-top:1px solid var(--auth-border); display:flex; justify-content:space-between; align-items:center;">
            <button id="btnClearNotifs" style="background:none; border:none; color:var(--auth-text-muted); font-size:0.7rem; cursor:pointer;">Clear All</button>
            <button id="btnOpenNotifSettings" style="background:none; border:none; color:var(--auth-accent-cyan); font-size:0.7rem; cursor:pointer; font-weight:600;">Alert Preferences</button>
          </div>
        </div>
      `;

      const wrapper = document.createElement('div');
      wrapper.innerHTML = modalHtml;
      document.body.appendChild(wrapper);
    }

    // ── 2. Top Bar Triggers & Header Wiring ──
    _bindHeaderTriggers() {
      const pathName = (window.location && window.location.pathname || '').toLowerCase();
      if (pathName.endsWith('login.html') || pathName.endsWith('signup.html')) return;

      // Wire existing dedicated profile/auth buttons first (avoid duplicating pills)
      const existingTriggers = document.querySelectorAll('#navLoginBtn, #topbarProfileLink, #authModalTriggerBtn, .topbar-profile-link');
      existingTriggers.forEach(el => {
        if (el.dataset.authBound === '1') return;
        el.dataset.authBound = '1';
        el.addEventListener('click', (e) => {
          e.preventDefault();
          if (this.supabase && this.supabase.isAuthenticated()) {
            this.openModal('cloud');
          } else {
            this.openModal('signin');
          }
        });
      });

      // Only inject one compact Sign In pill on headers without an existing account trigger
      const headerActions = document.querySelectorAll('.header-actions, .header-right, .topbar-zone-right, .topbar .controls, .nav-actions');
      headerActions.forEach(container => {
        if (container.querySelector('#navLoginBtn, #topbarProfileLink, #authModalTriggerBtn, .topbar-profile-link, .nav-auth-pill')) {
          return;
        }
        const authBtn = document.createElement('button');
        authBtn.type = 'button';
        authBtn.className = 'nav-auth-pill';
        authBtn.id = 'navAuthBtn';
        authBtn.title = 'Account Sign In & Cloud Sync';
        authBtn.innerHTML = `
          <span class="nav-auth-dot"></span>
          <span class="nav-auth-label">Sign In</span>
        `;
        authBtn.addEventListener('click', () => {
          if (this.supabase && this.supabase.isAuthenticated()) {
            this.openModal('cloud');
          } else {
            this.openModal('signin');
          }
        });
        container.appendChild(authBtn);
      });
    }

    // ── 3. Modal Events & Forms ──
    _bindModalEvents() {
      const overlay = document.getElementById('riskosAuthModalOverlay');
      const closeBtn = document.getElementById('authModalCloseBtn');
      const drawerClose = document.getElementById('closeNotifDrawerBtn');
      const drawerOverlay = document.getElementById('riskosNotifDrawerOverlay');

      if (closeBtn) closeBtn.addEventListener('click', () => this.closeModal());
      if (overlay) {
        overlay.addEventListener('click', (e) => {
          if (e.target === overlay) this.closeModal();
        });
      }

      if (drawerClose) drawerClose.addEventListener('click', () => this.toggleDrawer(false));

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          this.closeModal();
          this.toggleDrawer(false);
        }
      });

      // 1-Click Quick Demo buttons
      document.querySelectorAll('.auth-quick-demo-btn').forEach(demoBtn => {
        demoBtn.addEventListener('click', () => {
          if (!this.supabase || typeof this.supabase.signInLocalSandbox !== 'function') return;
          const status = document.getElementById('signInStatusMsg');
          this.supabase.signInLocalSandbox({
            email: demoBtn.dataset.email,
            fullName: demoBtn.dataset.name,
            role: demoBtn.dataset.role
          });
          this._updateAuthStatus();
          if (status) {
            status.className = 'auth-status-msg success';
            status.textContent = `Signed in as ${demoBtn.dataset.name} (${demoBtn.dataset.role}).`;
          }
          setTimeout(() => this.closeModal(), 450);
        });
      });

      // Tab switcher
      const tabBtns = document.querySelectorAll('.auth-tab-btn');
      tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
          const target = btn.dataset.tab;
          this.switchTab(target);
        });
      });

      // Sign In Form
      const formSignIn = document.getElementById('formSignIn');
      if (formSignIn) {
        formSignIn.addEventListener('submit', async (e) => {
          e.preventDefault();
          const email = document.getElementById('signInEmail').value.trim();
          const pass = document.getElementById('signInPassword').value;
          const status = document.getElementById('signInStatusMsg');
          const btn = document.getElementById('btnSubmitSignIn');

          btn.disabled = true;
          btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Authenticating...';
          status.className = 'auth-status-msg';

          try {
            if (email.endsWith('@riskos.internal') && typeof this.supabase.signInLocalSandbox === 'function') {
              this.supabase.signInLocalSandbox({ email });
            } else {
              await this.supabase.signIn({ email, password: pass });
            }
            status.className = 'auth-status-msg success';
            status.textContent = 'Authenticated! Syncing session...';
            try { await this.supabase.syncAll(); } catch (e) {}
            this._updateAuthStatus();
            setTimeout(() => {
              this.closeModal();
              btn.disabled = false;
              btn.innerHTML = '<i class="fa-solid fa-arrow-right-to-bracket"></i> <span>Sign In to Terminal Cloud</span>';
            }, 600);
          } catch (err) {
            status.className = 'auth-status-msg error';
            const msg = err?.message || 'Authentication failed. Please verify credentials.';
            status.innerHTML = `${msg} <button type="button" id="btnSignInSandboxFallback" style="margin-left:8px; background:rgba(34,211,238,0.16); border:1px solid rgba(34,211,238,0.45); color:#22d3ee; border-radius:6px; padding:2px 8px; font-size:0.7rem; cursor:pointer; font-weight:700;">Use Local Session</button>`;
            document.getElementById('btnSignInSandboxFallback')?.addEventListener('click', () => {
              this.supabase.signInLocalSandbox({ email });
              this._updateAuthStatus();
              this.closeModal();
            });
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-arrow-right-to-bracket"></i> <span>Sign In to Terminal Cloud</span>';
          }
        });
      }

      // Magic Link
      const btnMagic = document.getElementById('btnSendMagicLink');
      if (btnMagic) {
        btnMagic.addEventListener('click', async () => {
          const email = document.getElementById('signInEmail').value.trim();
          const status = document.getElementById('signInStatusMsg');
          if (!email) {
            status.className = 'auth-status-msg error';
            status.textContent = 'Please enter your email above first.';
            return;
          }
          status.className = 'auth-status-msg success';
          status.textContent = 'Sending passwordless magic link...';
          try {
            await this.supabase.signInWithOtp({ email });
            status.textContent = 'Magic link sent! Check your inbox to sign in.';
          } catch (e) {
            status.className = 'auth-status-msg error';
            status.textContent = e.message || 'Failed to dispatch magic link.';
          }
        });
      }

      // Sign Up Form
      const formSignUp = document.getElementById('formSignUp');
      if (formSignUp) {
        formSignUp.addEventListener('submit', async (e) => {
          e.preventDefault();
          const email = document.getElementById('signUpEmail').value.trim();
          const password = document.getElementById('signUpPassword').value;
          const fullName = document.getElementById('signUpFullName').value.trim();
          const phone = document.getElementById('signUpPhone').value.trim();
          const status = document.getElementById('signUpStatusMsg');
          const btn = document.getElementById('btnSubmitSignUp');

          btn.disabled = true;
          btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Provisioning...';

          try {
            const signUpRes = await this.supabase.signUp({ email, password, fullName, phone });
            if (signUpRes && !signUpRes.session && typeof this.supabase.signInLocalSandbox === 'function') {
              this.supabase.signInLocalSandbox({ email, fullName: fullName || email.split('@')[0] });
            }
            this._updateAuthStatus();
            status.className = 'auth-status-msg success';
            status.textContent = signUpRes?.needsEmailConfirmation
              ? 'Account created! Check your email to verify cloud sync (local terminal session active).'
              : 'Account created! Cloud sync active.';
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-user-plus"></i> <span>Create Cloud Account</span>';
            setTimeout(() => this.closeModal(), 900);
          } catch (err) {
            status.className = 'auth-status-msg error';
            status.textContent = err.message || 'Signup failed.';
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-user-plus"></i> Create Cloud Account';
          }
        });
      }

      // Save Notification Preferences
      const btnSaveNotif = document.getElementById('btnSaveNotifPreferences');
      if (btnSaveNotif) {
        btnSaveNotif.addEventListener('click', async () => {
          const status = document.getElementById('notifStatusMsg');
          const prefs = {
            email: document.getElementById('toggleNotifyEmail').checked,
            phone: document.getElementById('toggleNotifyPhone').checked,
            high_impact_news: document.getElementById('toggleNotifyNews').checked,
            var_breach: document.getElementById('toggleNotifyVar').checked,
            trade_fills: document.getElementById('toggleNotifyFills').checked
          };
          const phone = document.getElementById('profilePhoneNumber').value.trim();

          localStorage.setItem('riskos_notification_preferences', JSON.stringify(prefs));
          if (phone) localStorage.setItem('riskos_phone_number', phone);

          if (this.supabase && this.supabase.isAuthenticated()) {
            await this.supabase.updateProfile({ notification_preferences: prefs, phone }).catch(() => {});
          }

          status.className = 'auth-status-msg success';
          status.textContent = 'Preferences saved successfully.';
          setTimeout(() => { status.className = 'auth-status-msg'; }, 2000);
        });
      }

      // Cloud Sync Button
      const btnSync = document.getElementById('btnTriggerCloudSync');
      if (btnSync) {
        btnSync.addEventListener('click', async () => {
          const status = document.getElementById('syncStatusMsg');
          btnSync.disabled = true;
          btnSync.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Syncing...';
          try {
            const res = await this.supabase.syncAll();
            status.className = 'auth-status-msg success';
            status.textContent = `Sync completed! Synced ${res.transactionsCount || 0} transactions and ${res.watchlistCount || 0} watchlist items.`;
          } catch (e) {
            status.className = 'auth-status-msg error';
            status.textContent = 'Sync encountered an error: ' + e.message;
          } finally {
            btnSync.disabled = false;
            btnSync.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> <span>Sync Data to Cloud</span>';
          }
        });
      }

      // Sign Out Button
      const btnSignOut = document.getElementById('btnAuthSignOut');
      if (btnSignOut) {
        btnSignOut.addEventListener('click', async () => {
          if (this.supabase) {
            await this.supabase.signOut();
          }
          this._updateAuthStatus();
          const status = document.getElementById('syncStatusMsg');
          if (status) {
            status.className = 'auth-status-msg success';
            status.textContent = 'Signed out cleanly.';
          }
          this.switchTab('signin');
        });
      }

      // Notification Drawer actions
      const btnClear = document.getElementById('btnClearNotifs');
      if (btnClear) {
        btnClear.addEventListener('click', () => {
          localStorage.removeItem('riskos_notifications_inbox');
          this._renderNotifications();
        });
      }

      const btnOpenNotifSettings = document.getElementById('btnOpenNotifSettings');
      if (btnOpenNotifSettings) {
        btnOpenNotifSettings.addEventListener('click', () => {
          this.toggleDrawer(false);
          this.openModal('notifs');
        });
      }
    }

    // ── 4. Realtime Listeners ──
    _bindRealtimeEvents() {
      if (!this.supabase) return;

      this.supabase.onAuthStateChange(() => {
        this._updateAuthStatus();
      });

      this.supabase.onRealtime('NOTIFICATION_DISPATCHED', (alertItem) => {
        this._renderNotifications();
        this._showToast(alertItem.title, alertItem.body);
      });

      this.supabase.onRealtime('CLOUD_SYNC_COMPLETED', () => {
        this._updateAuthStatus();
      });
    }

    // ── 5. Modal Operations ──
    openModal(tab = 'signin') {
      const overlay = document.getElementById('riskosAuthModalOverlay');
      if (!overlay) return;
      this.switchTab(tab);
      overlay.classList.add('active');
    }

    closeModal() {
      const overlay = document.getElementById('riskosAuthModalOverlay');
      if (overlay) overlay.classList.remove('active');
    }

    switchTab(tabName) {
      this.activeTab = tabName;
      document.querySelectorAll('.auth-tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabName);
      });

      const panes = {
        signin: document.getElementById('authPaneSignIn'),
        signup: document.getElementById('authPaneSignUp'),
        notifs: document.getElementById('authPaneNotifs'),
        cloud: document.getElementById('authPaneCloud')
      };

      Object.entries(panes).forEach(([k, el]) => {
        if (el) el.classList.toggle('active', k === tabName);
      });
    }

    toggleDrawer(forceState) {
      const drawer = document.getElementById('riskosNotifDrawerOverlay');
      if (!drawer) return;
      if (typeof forceState === 'boolean') {
        drawer.classList.toggle('active', forceState);
      } else {
        drawer.classList.toggle('active');
      }
      if (drawer.classList.contains('active')) {
        this._renderNotifications();
      }
    }

    // ── 6. UI Synchronization ──
    _updateAuthStatus() {
      const isAuth = this.supabase && this.supabase.isAuthenticated();
      const user = this.supabase ? this.supabase.getUser() : null;
      const meta = (user && user.user_metadata) || {};
      const fullName = meta.full_name || meta.name || (user && user.email ? user.email.split('@')[0] : '');
      const shortName = fullName ? fullName.split(' ')[0] : 'Sign In';
      const initials = meta.initials || (fullName ? fullName.split(' ').map(s => s[0]).join('').substring(0, 2).toUpperCase() : 'TR');

      document.querySelectorAll('.nav-auth-pill').forEach(btn => {
        const label = btn.querySelector('.nav-auth-label');
        if (isAuth && user) {
          btn.classList.add('authenticated');
          if (label) label.textContent = shortName || 'Account';
        } else {
          btn.classList.remove('authenticated');
          if (label) label.textContent = 'Sign In';
        }
      });

      const navBtn = document.getElementById('navLoginBtn');
      const navName = document.getElementById('navUserName');
      const navAvatar = document.getElementById('navUserAvatar');
      if (navBtn) navBtn.classList.toggle('authenticated', Boolean(isAuth && user));
      if (navName) navName.textContent = isAuth && user ? shortName : 'Sign In';
      if (navAvatar) navAvatar.textContent = isAuth && user ? initials : 'TR';

      const tbBtn = document.getElementById('topbarProfileLink');
      const tbName = document.getElementById('topbarProfileName');
      const tbAvatar = document.getElementById('topbarProfileAvatar');
      if (tbBtn) tbBtn.classList.toggle('authenticated', Boolean(isAuth && user));
      if (tbName) tbName.textContent = isAuth && user ? shortName : 'Sign In';
      if (tbAvatar) tbAvatar.textContent = isAuth && user ? initials : 'TR';

      const signOutBtn = document.getElementById('btnAuthSignOut');
      if (signOutBtn) signOutBtn.style.display = isAuth ? 'inline-flex' : 'none';

      const badge = document.getElementById('cloudStatusBadge');
      if (badge) {
        if (isAuth) {
          const modeTag = this.supabase?.session?.is_local_sandbox ? 'LOCAL SESSION' : 'CLOUD CONNECTED';
          badge.textContent = `🟢 ${modeTag} (${user?.email || 'AUTH'})`;
          badge.style.color = 'var(--auth-accent-emerald)';
        } else {
          badge.textContent = '⚠️ GUEST / SIGNED OUT';
          badge.style.color = 'var(--auth-accent-amber)';
        }
      }
    }

    _renderNotifications() {
      const listEl = document.getElementById('notifDrawerList');
      const badgeEl = document.getElementById('navNotifCount');
      if (!this.supabase) return;

      const inbox = this.supabase.getNotificationsInbox();
      if (badgeEl) {
        badgeEl.textContent = String(inbox.length);
        badgeEl.style.display = inbox.length > 0 ? 'inline-block' : 'none';
      }

      if (!listEl) return;
      if (inbox.length === 0) {
        listEl.innerHTML = `
          <div style="text-align:center; padding:30px 10px; color:var(--auth-text-muted); font-size:0.75rem;">
            <i class="fa-regular fa-bell-slash" style="font-size:1.5rem; margin-bottom:8px; display:block;"></i>
            No active risk alerts or news catalyst dispatches.
          </div>
        `;
        return;
      }

      listEl.innerHTML = inbox.map(item => `
        <div class="notif-card">
          <div class="notif-card-header">
            <span>${item.type.replace('_', ' ')}</span>
            <span>${new Date(item.sent_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
          <div class="notif-card-title">${item.title}</div>
          <div style="color:#cbd5e1; font-size:0.72rem; line-height:1.35;">${item.body}</div>
        </div>
      `).join('');
    }

    _showToast(title, body) {
      const toast = document.createElement('div');
      toast.style.cssText = `
        position: fixed;
        bottom: 24px;
        right: 24px;
        background: rgba(14, 17, 23, 0.95);
        border: 1px solid var(--auth-accent-cyan);
        box-shadow: 0 10px 30px rgba(0,0,0,0.8), 0 0 16px rgba(34,211,238,0.25);
        border-radius: 10px;
        padding: 12px 18px;
        z-index: 99999;
        color: #fff;
        font-size: 0.8rem;
        max-width: 340px;
        backdrop-filter: blur(12px);
        animation: authModalPop 0.3s cubic-bezier(0.16, 1, 0.3, 1);
      `;
      toast.innerHTML = `
        <div style="font-weight:700; color:var(--auth-accent-cyan); margin-bottom:3px; display:flex; align-items:center; gap:6px;">
          <i class="fa-solid fa-bolt"></i> ${title}
        </div>
        <div style="font-size:0.72rem; color:#94a3b8;">${body}</div>
      `;
      document.body.appendChild(toast);
      setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.4s ease';
        setTimeout(() => toast.remove(), 400);
      }, 4500);
    }
  }

  const authController = new AuthModalController();
  root.RISKOS_AuthModal = authController;

})(typeof window !== 'undefined' ? window : global);
