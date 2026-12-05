/**
 * Module that exposes SyncPlay calls to external modules.
 * @module components/syncPlay/core/Controller
 */

import * as Helper from './Helper';
import { getSetting } from './Settings';
import actionsheet from '../../../components/actionSheet/actionSheet';
import globalize from '../../../lib/globalize';
import toast from '../../../components/toast/toast';
import { toFloat } from '../../../utils/string.ts';

/**
 * Seeks smaller than the configured threshold are considered personal nudges
 * and are applied to the group without confirmation. Bigger asks. The
 * threshold is a SyncPlay setting ('confirmSeekThreshold', in seconds,
 * default 30); 0 disables the confirmation entirely.
 */
function getBigSeekThresholdTicks() {
    const thresholdSeconds = toFloat(getSetting('confirmSeekThreshold'), 30.0);
    return thresholdSeconds * Helper.TicksPerMillisecond * 1000;
}

/**
 * Whether pause and resume in a group open a confirmation sheet with an
 * explicit group-vs-solo choice (SyncPlay setting 'confirmPause'). Off by
 * default: pause and resume apply to the group immediately, matching stock
 * Jellyfin behavior.
 */
function isPauseConfirmationEnabled() {
    return getSetting('confirmPause') === 'true';
}

/**
 * Class that exposes SyncPlay calls to external modules.
 */
class Controller {
    constructor() {
        this.manager = null;
    }

    /**
     * Initializes the controller.
     * @param {Manager} syncPlayManager The SyncPlay manager.
     */
    init(syncPlayManager) {
        this.manager = syncPlayManager;
    }

    /**
     * Asks how a group-affecting action should be applied: to the group or
     * only to this session.
     * @param {string} title The dialog title.
     * @param {string} text The dialog description.
     * @param {string} groupLabel The label for the group choice.
     * @param {string} soloLabel The label for the solo choice.
     * @returns {Promise} Resolves with 'group', 'solo' or null when dismissed.
     */
    _confirmGroupAction(title, text, groupLabel, soloLabel) {
        return actionsheet.show({
            title,
            text,
            items: [
                { id: 'group', name: groupLabel, icon: 'groups' },
                { id: 'solo', name: soloLabel, icon: 'person' }
            ],
            border: true,
            dialogClass: 'syncPlayGroupMenu'
        }).catch(() => null);
    }

    /**
     * Shows what a group-affecting action did, naming the group: the second
     * guard of group-explicit UX. Shown as an ambient toast after the fact,
     * without any extra clicks.
     */
    _announceGroupAction(messageKey, ...args) {
        if (this.manager.isSyncPlayEnabled()) {
            const groupInfo = this.manager.getGroupInfo();
            toast(globalize.translate(messageKey, groupInfo.GroupName, ...args));
        }
    }

    /**
     * Shows that an action applied only to this session, not the group.
     */
    _announceSoloAction(messageKey, ...args) {
        toast(globalize.translate(messageKey, ...args));
    }

    /**
     * Plays media for this session only, leaving the group untouched.
     * @param {Object} options The play data.
     */
    _soloPlay(options) {
        const apiClient = this.manager.getApiClient();
        this.manager.haltGroupPlayback(apiClient);
        this.manager.getPlayerWrapper().localPlay(options);
        this._announceSoloAction('MessageSyncPlayActionPlayedSelf');
    }

    /**
     * Toggles playback status in SyncPlay group.
     */
    playPause() {
        if (this.manager.isPlaying()) {
            this.pause();
        } else {
            this.unpause();
        }
    }

    /**
     * Unpauses playback in SyncPlay group.
     */
    unpause() {
        const apiClient = this.manager.getApiClient();
        const playerWrapper = this.manager.getPlayerWrapper();

        const groupUnpause = () => {
            apiClient.requestSyncPlayUnpause();
            this._announceGroupAction('MessageSyncPlayActionResumedGroup');
        };

        const soloUnpause = () => {
            playerWrapper.localUnpause();
            this._announceSoloAction('MessageSyncPlayActionResumedSelf');
        };

        if (this.manager.isSyncPlayEnabled() && isPauseConfirmationEnabled()) {
            const groupInfo = this.manager.getGroupInfo();
            this._confirmGroupAction(
                globalize.translate('LabelSyncPlayConfirmUnpauseTitle', groupInfo.GroupName),
                globalize.translate('LabelSyncPlayConfirmUnpauseText'),
                globalize.translate('LabelSyncPlayUnpauseForGroup'),
                globalize.translate('LabelSyncPlayUnpauseForSelf')
            ).then((choice) => {
                if (choice === 'group') {
                    groupUnpause();
                } else if (choice === 'solo') {
                    soloUnpause();
                }
            });
            return;
        }

        groupUnpause();
    }

    /**
     * Pauses playback in SyncPlay group.
     */
    pause() {
        const apiClient = this.manager.getApiClient();
        const playerWrapper = this.manager.getPlayerWrapper();

        const groupPause = () => {
            apiClient.requestSyncPlayPause();

            // Pause locally as well, to give the user some little control.
            playerWrapper.localPause();
            this._announceGroupAction('MessageSyncPlayActionPausedGroup');
        };

        const soloPause = () => {
            playerWrapper.localPause();
            this._announceSoloAction('MessageSyncPlayActionPausedSelf');
        };

        if (this.manager.isSyncPlayEnabled() && isPauseConfirmationEnabled()) {
            const groupInfo = this.manager.getGroupInfo();
            this._confirmGroupAction(
                globalize.translate('LabelSyncPlayConfirmPauseTitle', groupInfo.GroupName),
                globalize.translate('LabelSyncPlayConfirmPauseText'),
                globalize.translate('LabelSyncPlayPauseForGroup'),
                globalize.translate('LabelSyncPlayPauseForSelf')
            ).then((choice) => {
                if (choice === 'group') {
                    groupPause();
                } else if (choice === 'solo') {
                    soloPause();
                }
            });
            return;
        }

        groupPause();
    }

    /**
     * Seeks playback to specified position in SyncPlay group.
     * @param {number} positionTicks The position.
     */
    seek(positionTicks) {
        const apiClient = this.manager.getApiClient();

        const groupSeek = () => {
            apiClient.requestSyncPlaySeek({
                PositionTicks: positionTicks
            });
            this._announceGroupAction('MessageSyncPlayActionSeekGroup', Helper.formatTicks(positionTicks));
        };

        const soloSeek = () => {
            this.manager.haltGroupPlayback(apiClient);
            this.manager.getPlayerWrapper().localSeek(positionTicks);
            this._announceSoloAction('MessageSyncPlayActionSeekSelf');
        };

        // Confirm big seeks, since they move the whole group.
        const playerWrapper = this.manager.getPlayerWrapper();
        const currentPositionTicks = (playerWrapper.currentTime() || 0) * Helper.TicksPerMillisecond;
        const deltaTicks = Math.abs(positionTicks - currentPositionTicks);
        if (this.manager.isSyncPlayEnabled() && deltaTicks >= getBigSeekThresholdTicks() && deltaTicks > 0) {
            const groupInfo = this.manager.getGroupInfo();
            this._confirmGroupAction(
                globalize.translate('LabelSyncPlayConfirmSeekTitle', groupInfo.GroupName),
                globalize.translate('LabelSyncPlayConfirmSeekText'),
                globalize.translate('LabelSyncPlaySeekForGroup'),
                globalize.translate('LabelSyncPlaySeekForSelf')
            ).then((choice) => {
                if (choice === 'group') {
                    groupSeek();
                } else if (choice === 'solo') {
                    soloSeek();
                }
            });
            return;
        }

        groupSeek();
    }

    /**
     * Starts playback in SyncPlay group.
     * @param {Object} options The play data.
     */
    play(options) {
        const apiClient = this.manager.getApiClient();
        const sendPlayRequest = (items) => {
            const queue = items.map(item => item.Id);
            return apiClient.requestSyncPlaySetNewQueue({
                PlayingQueue: queue,
                PlayingItemPosition: options.startIndex ? options.startIndex : 0,
                StartPositionTicks: options.startPositionTicks ? options.startPositionTicks : 0
            });
        };

        const buildPlayRequest = () => {
            if (options.items) {
                return Helper.translateItemsForPlayback(apiClient, options.items, options).then(sendPlayRequest);
            } else {
                return Helper.getItemsForPlayback(apiClient, {
                    Ids: options.ids.join(',')
                }).then(function (result) {
                    return Helper.translateItemsForPlayback(apiClient, result.Items, options).then(sendPlayRequest);
                });
            }
        };

        // Playing something else replaces what the whole group is watching:
        // ask whether to change the group or play for this session only.
        if (this.manager.isSyncPlayEnabled()) {
            const groupInfo = this.manager.getGroupInfo();
            this._confirmGroupAction(
                globalize.translate('LabelSyncPlayConfirmPlayTitle', groupInfo.GroupName),
                globalize.translate('LabelSyncPlayConfirmPlayText'),
                globalize.translate('LabelSyncPlayPlayForGroup'),
                globalize.translate('LabelSyncPlayPlayForSelf')
            ).then((choice) => {
                if (choice === 'group') {
                    buildPlayRequest().then(() => {
                        this._announceGroupAction('MessageSyncPlayActionPlayedGroup');
                    });
                } else if (choice === 'solo') {
                    this._soloPlay(options);
                }
            });
            return;
        }

        return buildPlayRequest();
    }

    /**
     * Sets current playing item in SyncPlay group.
     * @param {string} playlistItemId The item playlist identifier.
     */
    setCurrentPlaylistItem(playlistItemId) {
        const apiClient = this.manager.getApiClient();
        apiClient.requestSyncPlaySetPlaylistItem({
            PlaylistItemId: playlistItemId
        });
    }

    /**
     * Clears the playlist of a SyncPlay group.
     * @param {Array} clearPlayingItem Whether to remove the playing item as well.
     */
    clearPlaylist(clearPlayingItem = false) {
        const apiClient = this.manager.getApiClient();
        apiClient.requestSyncPlayRemoveFromPlaylist({
            ClearPlaylist: true,
            ClearPlayingItem: clearPlayingItem
        });
    }

    /**
     * Removes items from SyncPlay group playlist.
     * @param {Array} playlistItemIds The items to remove.
     */
    removeFromPlaylist(playlistItemIds) {
        const apiClient = this.manager.getApiClient();
        apiClient.requestSyncPlayRemoveFromPlaylist({
            PlaylistItemIds: playlistItemIds
        });
    }

    /**
     * Moves an item in the SyncPlay group playlist.
     * @param {string} playlistItemId The item playlist identifier.
     * @param {number} newIndex The new position.
     */
    movePlaylistItem(playlistItemId, newIndex) {
        const apiClient = this.manager.getApiClient();
        apiClient.requestSyncPlayMovePlaylistItem({
            PlaylistItemId: playlistItemId,
            NewIndex: newIndex
        });
    }

    /**
     * Adds items to the SyncPlay group playlist.
     * @param {Object} options The items to add.
     * @param {string} mode The queue mode, optional.
     */
    queue(options, mode = 'Queue') {
        const apiClient = this.manager.getApiClient();
        if (options.items) {
            Helper.translateItemsForPlayback(apiClient, options.items, options).then((items) => {
                const itemIds = items.map(item => item.Id);
                apiClient.requestSyncPlayQueue({
                    ItemIds: itemIds,
                    Mode: mode
                });
            });
        } else {
            Helper.getItemsForPlayback(apiClient, {
                Ids: options.ids.join(',')
            }).then(function (result) {
                Helper.translateItemsForPlayback(apiClient, result.Items, options).then((items) => {
                    const itemIds = items.map(item => item.Id);
                    apiClient.requestSyncPlayQueue({
                        ItemIds: itemIds,
                        Mode: mode
                    });
                });
            });
        }
    }

    /**
     * Adds items to the SyncPlay group playlist after the playing item.
     * @param {Object} options The items to add.
     */
    queueNext(options) {
        this.queue(options, 'QueueNext');
    }

    /**
     * Plays next item from playlist in SyncPlay group.
     */
    nextItem() {
        const apiClient = this.manager.getApiClient();
        apiClient.requestSyncPlayNextItem({
            PlaylistItemId: this.manager.getQueueCore().getCurrentPlaylistItemId()
        });
    }

    /**
     * Plays previous item from playlist in SyncPlay group.
     */
    previousItem() {
        const apiClient = this.manager.getApiClient();
        apiClient.requestSyncPlayPreviousItem({
            PlaylistItemId: this.manager.getQueueCore().getCurrentPlaylistItemId()
        });
    }

    /**
     * Sets the repeat mode in SyncPlay group.
     * @param {string} mode The repeat mode.
     */
    setRepeatMode(mode) {
        const apiClient = this.manager.getApiClient();
        apiClient.requestSyncPlaySetRepeatMode({
            Mode: mode
        });
    }

    /**
     * Sets the shuffle mode in SyncPlay group.
     * @param {string} mode The shuffle mode.
     */
    setShuffleMode(mode) {
        const apiClient = this.manager.getApiClient();
        apiClient.requestSyncPlaySetShuffleMode({
            Mode: mode
        });
    }

    /**
     * Toggles the shuffle mode in SyncPlay group.
     */
    toggleShuffleMode() {
        let mode = this.manager.getQueueCore().getShuffleMode();
        mode = mode === 'Sorted' ? 'Shuffle' : 'Sorted';

        const apiClient = this.manager.getApiClient();
        apiClient.requestSyncPlaySetShuffleMode({
            Mode: mode
        });
    }
}

export default Controller;
