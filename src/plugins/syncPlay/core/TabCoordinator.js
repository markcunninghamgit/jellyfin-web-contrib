/**
 * Module that coordinates SyncPlay leadership between tabs of the same
 * browser profile. All tabs of one login share one session server-side,
 * so only one tab may run SyncPlay playback; otherwise the session's
 * single tracked position diverges between independent players.
 * Leadership is an exclusive Web Lock held by the owner tab until it
 * closes or abdicates; a waiting tab is granted the lock automatically
 * when the owner goes away. Follower tabs render the leader's announced
 * state and can request a takeover.
 * @module components/syncPlay/core/TabCoordinator
 */

import Events from '../../../utils/events.ts';

const LOCK_NAME = 'jellyfin-syncplay-leader';
const CHANNEL_NAME = 'jellyfin-syncplay';
const ANNOUNCE_INTERVAL = 2000;

/**
 * Class that manages SyncPlay leadership between tabs.
 */
class TabCoordinator {
    constructor() {
        this._isLeader = false;
        // Without the Web Locks or BroadcastChannel APIs there is no safe
        // coordination: fall back to the old uncoordinated behavior.
        this._legacy = false;
        this._requested = false;
        this._releaseLock = null;
        this._channel = null;
        this._stateProvider = null;
        this._announceTimer = null;
        this._leaderState = null;
    }

    /**
     * Starts competing for leadership. Must be called once per tab, before
     * any SyncPlay activity. The 'leadership-change' event fires when this
     * tab becomes (or stops being) the owner.
     */
    init() {
        if (this._requested) return;

        if (typeof navigator === 'undefined' || !navigator.locks || !navigator.locks.request
            || typeof BroadcastChannel === 'undefined') {
            this._legacy = true;
            this._isLeader = true;
            console.warn('[SyncPlay] Web Locks or BroadcastChannel unavailable; multi-tab coordination disabled.');
            Events.trigger(this, 'leadership-change', [true]);
            return;
        }

        this._requested = true;

        try {
            /* eslint-disable-next-line compat/compat */
            this._channel = new BroadcastChannel(CHANNEL_NAME);
            this._channel.onmessage = (event) => this._onMessage(event.data);
        } catch (e) {
            this._legacy = true;
            this._isLeader = true;
            console.warn('[SyncPlay] BroadcastChannel unavailable; multi-tab coordination disabled.', e);
            Events.trigger(this, 'leadership-change', [true]);
            return;
        }

        /* eslint-disable-next-line compat/compat */
        navigator.locks.request(LOCK_NAME, { mode: 'exclusive' }, (lock) => {
            if (!lock) return;

            this._setLeader(true);

            // Hold the lock until the tab goes away or abdication is
            // requested. A pending promise keeps the lock granted; when it
            // resolves (or the tab closes), a queued tab takes over.
            return new Promise((resolve) => {
                this._releaseLock = resolve;
            });
        });
    }

    /**
     * Whether this tab may run SyncPlay. True in legacy mode.
     * @returns {boolean} _true_ if this tab owns SyncPlay.
     */
    isLeader() {
        return this._legacy || this._isLeader;
    }

    /**
     * The leader's last announced SyncPlay state, as seen by a follower.
     * @returns {Object|null} The leader state, or null if none received.
     */
    getLeaderState() {
        return this._leaderState;
    }

    /**
     * Sets the callback the leader uses to read its own SyncPlay state for
     * announcements to follower tabs.
     * @param {Function} provider Returns the leader's state object.
     */
    setStateProvider(provider) {
        this._stateProvider = provider;
    }

    _setLeader(isLeader) {
        if (this._isLeader === isLeader) return;

        this._isLeader = isLeader;
        if (isLeader) {
            this._startAnnouncing();
        } else {
            this._stopAnnouncing();
        }

        Events.trigger(this, 'leadership-change', [isLeader]);
    }

    _startAnnouncing() {
        if (this._announceTimer || !this._channel) return;

        this._announceTimer = setInterval(() => {
            if (!this._isLeader || !this._stateProvider) return;

            try {
                this._channel.postMessage({ type: 'state', state: this._stateProvider() });
            } catch (e) {
                console.warn('[SyncPlay] failed to announce tab state:', e);
            }
        }, ANNOUNCE_INTERVAL);
    }

    _stopAnnouncing() {
        if (!this._announceTimer) return;

        clearInterval(this._announceTimer);
        this._announceTimer = null;
    }

    _onMessage(msg) {
        if (!msg || !msg.type) return;

        switch (msg.type) {
            case 'state':
                if (!this._isLeader) {
                    this._leaderState = msg.state;
                    Events.trigger(this, 'leader-state', [msg.state]);
                }
                break;
            case 'takeover-request':
                if (this._isLeader && this._releaseLock) {
                    console.debug('[SyncPlay] abdicating after takeover request from another tab');
                    this.abdicate();
                }
                break;
            default:
                break;
        }
    }

    /**
     * Follower asks the current leader to step down and waits for the lock.
     * @param {number} timeoutMs How long to wait for leadership.
     * @returns {Promise} Fulfilled once this tab is the leader.
     */
    requestTakeover(timeoutMs = 10000) {
        if (this.isLeader()) return Promise.resolve();
        if (!this._channel) return Promise.reject(new Error('SyncPlay tab coordination is not active.'));

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                Events.off(this, 'leadership-change', onChange);
                reject(new Error('SyncPlay takeover timed out.'));
            }, timeoutMs);

            const onChange = () => {
                if (this.isLeader()) {
                    clearTimeout(timer);
                    Events.off(this, 'leadership-change', onChange);
                    resolve();
                }
            };

            Events.on(this, 'leadership-change', onChange);
            this._channel.postMessage({ type: 'takeover-request' });
        });
    }

    /**
     * Leader voluntarily releases leadership while staying open (takeover).
     */
    abdicate() {
        if (!this._isLeader) return;

        try {
            this._channel?.postMessage({ type: 'abdicated' });
        } catch (e) {
            console.warn('[SyncPlay] failed to broadcast abdication:', e);
        }

        this._setLeader(false);

        if (this._releaseLock) {
            const release = this._releaseLock;
            this._releaseLock = null;
            release();
        }
    }
}

/** TabCoordinator singleton. */
const tabCoordinator = new TabCoordinator();
export default tabCoordinator;
