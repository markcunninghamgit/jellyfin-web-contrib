/**
 * Module that renders a persistent banner while this session is in a
 * SyncPlay group, so the group state is unmistakable at all times.
 * @module components/syncPlay/ui/groupBanner
 */

import { PluginType } from 'constants/pluginType';
import layoutManager from '../../../components/layoutManager';
import { pluginManager } from '../../../components/pluginManager';
import globalize from '../../../lib/globalize';
import Events from '../../../utils/events.ts';
import * as Helper from '../core/Helper';
import TabCoordinator from '../core/TabCoordinator';
import { getSetting } from '../core/Settings';

import './groupBanner.scss';

const BANNER_ID = 'syncplay-group-banner';
const WAITING_ID = 'syncplay-waiting-banner';
const OTHER_TAB_ID = 'syncplay-othertab-banner';

/**
 * Class that manages the SyncPlay group banner.
 */
class GroupBanner {
    constructor() {
        this.bannerElement = null;
        this.waitingElement = null;
        this.SyncPlay = null;
        this.groupState = null;
        this.otherTabElement = null;

        Events.on(TabCoordinator, 'leader-state', (_event, state) => this.updateOtherTab(state));
        Events.on(TabCoordinator, 'leadership-change', (_event, isLeader) => {
            if (isLeader) this.hideOtherTab();
        });

        Events.on(pluginManager, 'registered', (_event, plugin) => {
            if (plugin.type === PluginType.SyncPlay) {
                this.bind(plugin.instance);
            }
        });

        const plugin = pluginManager.firstOfType(PluginType.SyncPlay);
        if (plugin) {
            this.bind(plugin.instance);
        }
    }

    bind(SyncPlay) {
        if (this.SyncPlay) return;

        this.SyncPlay = SyncPlay;
        Events.on(SyncPlay.Manager, 'enabled', (_event, enabled) => {
            if (enabled) {
                this.show();
            } else {
                this.hide();
            }
        });
        Events.on(SyncPlay.Manager, 'group-update', () => this.update());
        Events.on(SyncPlay.Manager, 'group-state-change', (_event, state, _reason, waitingFor) => {
            this.groupState = state;
            this.update();
            this.updateWaiting(state, waitingFor);
        });
    }

    show() {
        if (this.bannerElement || layoutManager.modern) return;

        // bannerStyle: 'theme' (default, theme colors), 'accent' (fixed
        // distinct purple) or 'stock' (no banner, no player accent).
        const style = getSetting('bannerStyle') || 'theme';
        const header = document.querySelector('.skinHeader');

        if (style !== 'stock') {
            this.bannerElement = document.createElement('div');
            this.bannerElement.id = BANNER_ID;
            // Mount into the fixed page header when possible so the banner sits
            // directly under the app's own header in every layout.
            (header ?? document.body).appendChild(this.bannerElement);
            document.body.classList.add('syncplay-active');
        }

        document.body.classList.toggle('syncplay-banner-accent', style === 'accent');

        if (this.bannerElement) {
            this.update();
        }
    }

    hide() {
        if (this._ticker) {
            clearInterval(this._ticker);
            this._ticker = null;
        }

        if (this.bannerElement) {
            this.bannerElement.remove();
            this.bannerElement = null;
        }

        this.hideWaiting();
        document.body.classList.remove('syncplay-active');
        document.body.classList.remove('syncplay-banner-accent');
    }

    /**
     * Shows or updates the waiting strip that distinguishes a sync auto-pause
     * from a user pause, naming the members the group is waiting on.
     * @param {string} state The group state.
     * @param {Array} waitingFor The members the group is waiting on.
     */
    updateWaiting(state, waitingFor) {
        // In the modern layout this banner never mounts; without the fixed
        // header there is nowhere to attach the waiting strip.
        if (layoutManager.modern || state !== 'Waiting' || !waitingFor || waitingFor.length === 0) {
            this.hideWaiting();
            return;
        }

        if (!this.waitingElement) {
            this.waitingElement = document.createElement('div');
            this.waitingElement.id = WAITING_ID;
            // Even in 'stock' banner mode the waiting strip is shown: it is
            // the sync-pause signal, not part of the persistent banner look.
            (this.bannerElement?.parentElement ?? document.querySelector('.skinHeader') ?? document.body).appendChild(this.waitingElement);
        }

        this.waitingElement.innerText = globalize.translate('LabelSyncPlayWaitingFor', waitingFor.join(', '));
    }

    hideWaiting() {
        if (!this.waitingElement) return;

        this.waitingElement.remove();
        this.waitingElement = null;
    }

    /**
     * Follower tabs show what the leading tab of this session is doing.
     * @param {Object} state The leader's announced SyncPlay state.
     */
    updateOtherTab(state) {
        if (layoutManager.modern || TabCoordinator.isLeader() || !state || !state.enabled) {
            this.hideOtherTab();
            return;
        }

        if (!this.otherTabElement) {
            this.otherTabElement = document.createElement('div');
            this.otherTabElement.id = OTHER_TAB_ID;
            const header = document.querySelector('.skinHeader');
            (header ?? document.body).appendChild(this.otherTabElement);
        }

        const media = state.playingItemName ?
            `${state.playingItemName}` :
            globalize.translate('LabelSyncPlayNoMedia');

        this.otherTabElement.innerText = globalize.translate(
            'LabelSyncPlayOtherTabBanner',
            state.groupName || '',
            media
        );
    }

    hideOtherTab() {
        if (!this.otherTabElement) return;

        this.otherTabElement.remove();
        this.otherTabElement = null;
    }

    update() {
        if (!this.bannerElement) return;

        const groupInfo = this.SyncPlay?.Manager.getGroupInfo();
        if (!groupInfo) return;

        const state = this.groupState || groupInfo.State;
        const members = Helper.formatGroupMembers(groupInfo).join(', ');
        const stateLabel = Helper.formatGroupState(state);

        const media = groupInfo.PlayingItemName ?
            `${groupInfo.PlayingItemName} (${Helper.formatTicks(Helper.estimateGroupPositionTicks(groupInfo))})` :
            globalize.translate('LabelSyncPlayNoMedia');

        this.bannerElement.innerText = globalize.translate(
            'LabelSyncPlayBanner',
            groupInfo.GroupName,
            stateLabel,
            media,
            members
        );

        this._updateTicker();
    }

    /**
     * Starts or stops the once-per-second refresh of the live playback
     * position in the banner.
     */
    _updateTicker() {
        const state = this.groupState || this.SyncPlay?.Manager.getGroupInfo()?.State;
        const shouldTick = this.bannerElement && state === 'Playing';

        if (shouldTick && !this._ticker) {
            this._ticker = setInterval(() => this.update(), 1000);
        } else if (!shouldTick && this._ticker) {
            clearInterval(this._ticker);
            this._ticker = null;
        }
    }
}

/** GroupBanner singleton. */
const groupBanner = new GroupBanner();
export default groupBanner;
