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

import './groupBanner.scss';

const BANNER_ID = 'syncplay-group-banner';

/**
 * Class that manages the SyncPlay group banner.
 */
class GroupBanner {
    constructor() {
        this.bannerElement = null;
        this.SyncPlay = null;
        this.groupState = null;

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
        Events.on(SyncPlay.Manager, 'group-state-change', (_event, state) => {
            this.groupState = state;
            this.update();
        });
    }

    show() {
        if (this.bannerElement || layoutManager.modern) return;

        this.bannerElement = document.createElement('div');
        this.bannerElement.id = BANNER_ID;
        // Mount into the fixed page header when possible so the banner sits
        // directly under the app's own header in every layout.
        const header = document.querySelector('.skinHeader');
        (header ?? document.body).appendChild(this.bannerElement);
        document.body.classList.add('syncplay-active');
        this.update();
    }

    hide() {
        if (!this.bannerElement) return;

        this.bannerElement.remove();
        this.bannerElement = null;
        document.body.classList.remove('syncplay-active');
    }

    update() {
        if (!this.bannerElement) return;

        const groupInfo = this.SyncPlay?.Manager.getGroupInfo();
        if (!groupInfo) return;

        const state = this.groupState || groupInfo.State;
        const members = Helper.formatGroupMembers(groupInfo).join(', ');
        const stateLabel = Helper.formatGroupState(state);

        const media = groupInfo.PlayingItemName ?
            `${groupInfo.PlayingItemName} (${Helper.formatTicks(groupInfo.CurrentPositionTicks)})` :
            globalize.translate('LabelSyncPlayNoMedia');

        this.bannerElement.innerText = globalize.translate(
            'LabelSyncPlayBanner',
            groupInfo.GroupName,
            stateLabel,
            media,
            members
        );
    }
}

/** GroupBanner singleton. */
const groupBanner = new GroupBanner();
export default groupBanner;
