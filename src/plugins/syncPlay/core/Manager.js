/**
 * Module that manages the SyncPlay feature.
 * @module components/syncPlay/core/Manager
 */

import * as Helper from './Helper';
import TimeSyncCore from './timeSync/TimeSyncCore';
import PlaybackCore from './PlaybackCore';
import QueueCore from './QueueCore';
import Controller from './Controller';
import TabCoordinator from './TabCoordinator';
import toast from '../../../components/toast/toast';
import globalize from '../../../lib/globalize';
import Events from '../../../utils/events.ts';

/**
 * Class that manages the SyncPlay feature.
 */
class Manager {
    /**
     * Creates an instance of SyncPlay Manager.
     * @param {PlayerFactory} playerFactory The PlayerFactory instance.
     */
    constructor(playerFactory) {
        this.playerFactory = playerFactory;
        this.apiClient = null;

        this.timeSyncCore = new TimeSyncCore();
        this.playbackCore = new PlaybackCore();
        this.queueCore = new QueueCore();
        this.controller = new Controller();

        this.syncMethod = 'None'; // Used for stats.

        this.groupInfo = null;
        this.syncPlayEnabledAt = null; // Server time of when SyncPlay has been enabled.
        this.syncPlayReady = false; // SyncPlay is ready after first ping to server.
        this.queuedCommand = null; // Queued playback command, applied when SyncPlay is ready.
        this.followingGroupPlayback = true; // Follow or ignore group playback.
        this.lastPlaybackCommand = null; // Last received playback command from server, tracks state of group.

        this.currentPlayer = null;
        this.playerWrapper = null;
    }

    /**
     * Initialise SyncPlay.
     * @param {Object} apiClient The ApiClient.
     */
    init(apiClient) {
        // Set ApiClient.
        this.updateApiClient(apiClient);

        // Get default player wrapper.
        this.playerWrapper = this.playerFactory.getDefaultWrapper(this);

        // Initialize components.
        this.timeSyncCore.init(this);
        this.playbackCore.init(this);
        this.queueCore.init(this);
        this.controller.init(this);

        // Watch for a silent SyncPlay channel: if heartbeats and other
        // messages stop arriving, assume the websocket died and rejoin.
        this._lastSyncPlayMessageAt = Date.now();
        this._stalenessTimer = setInterval(() => this._checkSyncPlayChannel(), 20000);

        Events.on(this.timeSyncCore, 'time-sync-server-update', (event, timeOffset, ping) => {
            // Report ping back to server.
            if (this.isSyncPlayEnabled()) {
                this.getApiClient().sendSyncPlayPing({
                    Ping: ping
                });
            }
        });
    }

    /**
     * Checks whether the SyncPlay channel went silent (dropped websocket) and
     * transparently rejoins the group if the session is still a member.
     */
    _checkSyncPlayChannel() {
        if (!this.isSyncPlayEnabled()) {
            return;
        }

        // Three missed heartbeats (interval is 30 seconds server-side).
        const StaleAfterMillis = 90000;
        if (Date.now() - this._lastSyncPlayMessageAt > StaleAfterMillis) {
            console.warn('[SyncPlay] no messages from the server for a while, trying to rejoin the group.');
            this.rejoinAfterConnectionDrop();
        }
    }

    /**
     * Re-syncs this session with the group after a websocket drop: re-checks
     * membership and rejoins if still a member, otherwise disables SyncPlay.
     * Uses REST, which does not depend on the dropped websocket.
     */
    rejoinAfterConnectionDrop() {
        if (this._rejoinInFlight || !this.isSyncPlayEnabled()) {
            return;
        }

        this._rejoinInFlight = true;

        const apiClient = this.getApiClient();
        const groupInfo = this.groupInfo;
        apiClient.getSyncPlayGroups().then(response => {
            return response.json();
        }).then(groups => {
            const ownGroup = groups.find(group => group.IsMember);
            if (ownGroup && groupInfo && ownGroup.GroupId === groupInfo.GroupId) {
                console.debug('[SyncPlay] rejoining group', ownGroup.GroupId);
                apiClient.joinSyncPlayGroup({
                    GroupId: ownGroup.GroupId
                });
            } else if (ownGroup) {
                console.warn('[SyncPlay] membership moved to group', ownGroup.GroupId);
                this.disableSyncPlay(false);
                apiClient.joinSyncPlayGroup({
                    GroupId: ownGroup.GroupId
                });
            } else if (groupInfo) {
                // The websocket drop ends the session server-side, which also
                // removes it from the group: no IsMember group will be listed.
                // If the group still exists, rejoin it to transparently recover
                // the membership; only give up when the group itself is gone.
                const remembered = groups.find(group => group.GroupId === groupInfo.GroupId);
                if (remembered) {
                    console.debug('[SyncPlay] rejoining group after session drop', remembered.GroupId);
                    apiClient.joinSyncPlayGroup({
                        GroupId: remembered.GroupId
                    });
                } else {
                    console.warn('[SyncPlay] group is gone.');
                    this.disableSyncPlay(true);
                }
            } else {
                console.warn('[SyncPlay] no longer a member of any group.');
                this.disableSyncPlay(true);
            }

            this.timeSyncCore.forceUpdate();
        }).catch(error => {
            console.warn('[SyncPlay] rejoin attempt failed:', error);
        }).finally(() => {
            this._rejoinInFlight = false;
            this._lastSyncPlayMessageAt = Date.now();
        });
    }

    /**
     * Update active ApiClient.
     * @param {ApiClient|undefined} apiClient The ApiClient.
     */
    updateApiClient(apiClient) {
        if (!apiClient) {
            throw new Error('ApiClient is null!');
        }

        if (this.apiClient !== apiClient) {
            // React to the application-level websocket dropping: the socket
            // itself reconnects inside the ApiClient, but any state missed
            // while it was down has to be recovered by rejoining.
            Events.off(this.apiClient ?? apiClient, 'websocketclose', this._onWebsocketClose);
            this._onWebsocketClose = () => {
                if (this.isSyncPlayEnabled()) {
                    console.warn('[SyncPlay] websocket closed, rejoining to resync.');
                    this.rejoinAfterConnectionDrop();
                }
            };
            Events.on(apiClient, 'websocketclose', this._onWebsocketClose);
        }

        this.apiClient = apiClient;
    }

    /**
     * Gets the time sync core.
     * @returns {TimeSyncCore} The time sync core.
     */
    getTimeSyncCore() {
        return this.timeSyncCore;
    }

    /**
     * Gets the playback core.
     * @returns {PlaybackCore} The playback core.
     */
    getPlaybackCore() {
        return this.playbackCore;
    }

    /**
     * Gets the queue core.
     * @returns {QueueCore} The queue core.
     */
    getQueueCore() {
        return this.queueCore;
    }

    /**
     * Gets the controller used to manage SyncPlay playback.
     * @returns {Controller} The controller.
     */
    getController() {
        return this.controller;
    }

    /**
     * Gets the player wrapper used to control local playback.
     * @returns {SyncPlayGenericPlayer} The player wrapper.
     */
    getPlayerWrapper() {
        return this.playerWrapper;
    }

    /**
     * Gets the ApiClient used to communicate with the server.
     * @returns {Object} The ApiClient.
     */
    getApiClient() {
        return this.apiClient;
    }

    /**
     * Gets the last playback command, if any.
     * @returns {Object} The playback command.
     */
    getLastPlaybackCommand() {
        return this.lastPlaybackCommand;
    }

    /**
     * Called when the player changes.
     */
    onPlayerChange(newPlayer) {
        this.bindToPlayer(newPlayer);
    }

    /**
     * Binds to the player's events.
     * @param {Object} player The player.
     */
    bindToPlayer(player) {
        this.releaseCurrentPlayer();

        if (!player) {
            return;
        }

        this.playerWrapper.unbindFromPlayer();

        this.currentPlayer = player;
        this.playerWrapper = this.playerFactory.getWrapper(player, this);

        if (this.isSyncPlayEnabled()) {
            this.playerWrapper.bindToPlayer();
        }

        Events.trigger(this, 'playerchange', [this.currentPlayer]);
    }

    /**
     * Removes the bindings from the current player's events.
     */
    releaseCurrentPlayer() {
        this.currentPlayer = null;
        this.playerWrapper.unbindFromPlayer();

        this.playerWrapper = this.playerFactory.getDefaultWrapper(this);
        if (this.isSyncPlayEnabled()) {
            this.playerWrapper.bindToPlayer();
        }

        Events.trigger(this, 'playerchange', [this.currentPlayer]);
    }

    /**
     * Handles a group update from the server.
     * @param {Object} cmd The group update.
     * @param {Object} apiClient The ApiClient.
     */
    processGroupUpdate(cmd, apiClient) {
        // Follower tabs of the leading tab share this session and its
        // websockets: they must not react to group updates at all.
        if (!TabCoordinator.isLeader()) {
            console.debug('[SyncPlay.Manager] not the leading tab, ignoring group update:', cmd.Type);
            return;
        }

        console.debug('[SyncPlay.Manager] processGroupUpdate:', cmd);
        this._lastSyncPlayMessageAt = Date.now();
        switch (cmd.Type) {
            case 'Heartbeat':
                // Liveness signal from the server; a fresh time measurement
                // doubles as a ping reply and keeps the member stats current.
                this.timeSyncCore.forceUpdate();
                break;
            case 'PlayQueue':
                this.queueCore.updatePlayQueue(apiClient, cmd.Data);
                // The playing item (banner media line) changed with the queue.
                this.scheduleGroupInfoRefresh();
                break;
            case 'UserJoined':
                toast(globalize.translate('MessageSyncPlayUserJoined', cmd.Data));
                if (!this.groupInfo.Participants) {
                    this.groupInfo.Participants = [cmd.Data];
                } else {
                    this.groupInfo.Participants.push(cmd.Data);
                }
                this.scheduleGroupInfoRefresh();
                Events.trigger(this, 'group-update', [{ ...this.groupInfo }]);
                break;
            case 'UserLeft':
                toast(globalize.translate('MessageSyncPlayUserLeft', cmd.Data));
                if (this.groupInfo.Participants) {
                    this.groupInfo.Participants = this.groupInfo.Participants.filter((user) => user !== cmd.Data);
                }
                this.scheduleGroupInfoRefresh();
                Events.trigger(this, 'group-update', [{ ...this.groupInfo }]);
                break;
            case 'GroupJoined':
                cmd.Data.LastUpdatedAt = new Date(cmd.Data.LastUpdatedAt);
                this.enableSyncPlay(apiClient, cmd.Data, true);
                Events.trigger(this, 'group-update', [ cmd.Data ]);
                break;
            case 'SyncPlayIsDisabled':
                toast(globalize.translate('MessageSyncPlayIsDisabled'));
                break;
            case 'NotInGroup':
            case 'GroupLeft':
                this.disableSyncPlay(true);
                Events.trigger(this, 'group-update', []);
                break;
            case 'GroupUpdate':
                cmd.Data.LastUpdatedAt = new Date(cmd.Data.LastUpdatedAt);
                this.groupInfo = cmd.Data;
                Events.trigger(this, 'group-update', [ cmd.Data ]);
                break;
            case 'StateUpdate': {
                console.debug('[SyncPlay] state update:', cmd.Data.State, cmd.Data.Reason, cmd.Data.WaitingFor);
                Events.trigger(this, 'group-state-update', [cmd.Data.State, cmd.Data.Reason]);
                // The banners listen for this one and use the waiting list to
                // tell a sync auto-pause apart from a user pause.
                Events.trigger(this, 'group-state-change', [cmd.Data.State, cmd.Data.Reason, cmd.Data.WaitingFor ?? []]);
                // Refresh the group info (media line, member states) after a
                // state transition; the debounced fetch is cheap.
                this.scheduleGroupInfoRefresh();
                break;
            }
            case 'GroupDoesNotExist':
                toast(globalize.translate('MessageSyncPlayGroupDoesNotExist'));
                break;
            case 'CreateGroupDenied':
                toast(globalize.translate('MessageSyncPlayCreateGroupDenied'));
                break;
            case 'JoinGroupDenied':
                toast(globalize.translate('MessageSyncPlayJoinGroupDenied'));
                break;
            case 'LibraryAccessDenied':
                toast(globalize.translate('MessageSyncPlayLibraryAccessDenied'));
                break;
            default:
                console.error(`[SyncPlay.Manager] processGroupUpdate: command ${cmd.Type} not recognised.`);
                break;
        }
    }

    /**
     * Handles a playback command from the server.
     * @param {Object|null} cmd The playback command.
     */
    processCommand(cmd) {
        if (cmd === null) return;
        this._lastSyncPlayMessageAt = Date.now();

        if (typeof cmd.When === 'string') {
            cmd.When = new Date(cmd.When);
            cmd.EmittedAt = new Date(cmd.EmittedAt);
            cmd.PositionTicks = cmd.PositionTicks ? parseInt(cmd.PositionTicks, 10) : null;
        }

        if (!this.isSyncPlayEnabled()) {
            console.debug('SyncPlay processCommand: SyncPlay not enabled, ignoring command.', cmd);
            return;
        }

        if (cmd.EmittedAt.getTime() < this.syncPlayEnabledAt.getTime()) {
            console.debug('SyncPlay processCommand: ignoring old command.', cmd);
            return;
        }

        if (!this.syncPlayReady) {
            console.debug('SyncPlay processCommand: SyncPlay not ready, queued command.', cmd);
            this.queuedCommand = cmd;
            return;
        }

        this.lastPlaybackCommand = cmd;

        if (!this.isPlaybackActive()) {
            console.debug('SyncPlay processCommand: no active player!');
            return;
        }

        // Make sure command matches playing item in playlist.
        const playlistItemId = this.queueCore.getCurrentPlaylistItemId();
        if (cmd.PlaylistItemId !== playlistItemId && cmd.Command !== 'Stop') {
            console.error('SyncPlay processCommand: playlist item does not match!', cmd);
            return;
        }

        console.log(`SyncPlay will ${cmd.Command} at ${cmd.When} (in ${cmd.When.getTime() - Date.now()} ms)${cmd.PositionTicks ? '' : ' from ' + cmd.PositionTicks}.`);

        this.playbackCore.applyCommand(cmd);
    }

    /**
     * Notifies server that this client is following group's playback.
     * @param {Object} apiClient The ApiClient.
     * @returns {Promise} A Promise fulfilled upon request completion.
     */
    followGroupPlayback(apiClient) {
        this.followingGroupPlayback = true;

        return apiClient.requestSyncPlaySetIgnoreWait({
            IgnoreWait: false
        });
    }

    /**
     * Starts this client's playback and loads the group's play queue.
     * @param {Object} apiClient The ApiClient.
     */
    resumeGroupPlayback(apiClient) {
        this.followGroupPlayback(apiClient).then(() => {
            this.queueCore.startPlayback(apiClient);
        });
    }

    /**
     * Stops this client's playback and notifies server to be ignored in group wait.
     * @param {Object} apiClient The ApiClient.
     */
    haltGroupPlayback(apiClient) {
        this.followingGroupPlayback = false;

        apiClient.requestSyncPlaySetIgnoreWait({
            IgnoreWait: true
        });
        this.playbackCore.localStop();
    }

    /**
     * Whether this client is following group playback.
     * @returns {boolean} _true_ if client should play group's content, _false_ otherwise.
     */
    isFollowingGroupPlayback() {
        return this.followingGroupPlayback;
    }

    /**
     * Checks whether this session already belongs to a group (e.g. after a page
     * refresh) and re-joins it. The server flags the group with IsMember in the
     * group listing; joining a group the session is already in is a restore
     * operation server-side (no membership counter changes). If the refresh
     * was slow enough that the server ended the old session, the last joined
     * group is remembered locally and rejoined instead.
     * @param {Object} apiClient The ApiClient.
     */
    adoptExistingMembership(apiClient) {
        if (this.isSyncPlayEnabled()) {
            return;
        }

        // Only the leading tab of this browser may adopt the session's
        // membership; follower tabs show the leader's state instead.
        if (!TabCoordinator.isLeader()) {
            console.debug('[SyncPlay] another tab owns SyncPlay; skipping membership adoption.');
            return;
        }

        if (this._membershipAdopted) {
            return;
        }

        this._membershipAdopted = true;

        const client = apiClient || this.apiClient;
        if (!client) {
            this._membershipAdopted = false;
            return;
        }

        console.debug('[SyncPlay] checking for an existing group membership.');
        client.getSyncPlayGroups().then(response => {
            return response.json();
        }).then(groups => {
            // The GroupJoined update is broadcast over the websocket, which may
            // not be connected yet this early in the page load. After the join
            // request resolves, adopt the membership directly from the group
            // info at hand if the broadcast has not done so already.
            const adoptAfterJoin = (groupInfo) => {
                if (this.isSyncPlayEnabled()) {
                    return;
                }

                console.debug('[SyncPlay] adopting membership of group', groupInfo.GroupId, groupInfo.GroupName);
                this.enableSyncPlay(client, {
                    ...groupInfo,
                    LastUpdatedAt: new Date(groupInfo.LastUpdatedAt)
                }, false);

                // The quiet-restore queue update can race the enable and get
                // dropped while SyncPlay is not ready yet; playback commands
                // with no active player are dropped too, so the adopted
                // session could sit idle while the group plays. If that
                // happens, start playback explicitly.
                setTimeout(() => {
                    if (!this.isSyncPlayEnabled() || !this.isFollowingGroupPlayback()) {
                        return;
                    }

                    const info = this.getGroupInfo();
                    if (info?.State === 'Playing' && !this.isPlaybackActive()) {
                        console.debug('[SyncPlay] adopted a playing group but no playback started; resuming group playback.');
                        this.resumeGroupPlayback(client);
                    }
                }, 5000);
            };

            const ownGroup = groups.find(group => group.IsMember);
            if (ownGroup) {
                console.debug('[SyncPlay] adopting membership of group', ownGroup.GroupId, ownGroup.GroupName);
                client.joinSyncPlayGroup({
                    GroupId: ownGroup.GroupId
                }).then(() => adoptAfterJoin(ownGroup)).catch(error => {
                    console.warn('[SyncPlay] could not rejoin group:', error);
                });
                return;
            }

            // The old session may have ended during the reload; rejoin the
            // remembered group instead, if it still exists.
            const lastGroupId = localStorage.getItem('syncplay.lastGroupId');
            const remembered = groups.find(group => group.GroupId === lastGroupId);
            if (lastGroupId && remembered) {
                console.debug('[SyncPlay] rejoining remembered group', remembered.GroupId, remembered.GroupName);
                client.joinSyncPlayGroup({
                    GroupId: remembered.GroupId
                }).then(() => adoptAfterJoin(remembered)).catch(error => {
                    console.warn('[SyncPlay] could not rejoin remembered group:', error);
                });
            }
        }).catch(error => {
            // Not signed in yet, or SyncPlay not accessible; try again later.
            this._membershipAdopted = false;
            console.debug('[SyncPlay] membership check failed:', error);
        });
    }

    /**
     * Re-fetches the group info from the server, debounced, to refresh the
     * member list (user@device, buffering state) after membership changes.
     */
    scheduleGroupInfoRefresh() {
        if (this._groupInfoRefreshTimer || !this.isSyncPlayEnabled()) {
            return;
        }

        this._groupInfoRefreshTimer = setTimeout(() => {
            this._groupInfoRefreshTimer = null;
            if (!this.isSyncPlayEnabled() || !this.groupInfo) {
                return;
            }

            this.getApiClient().getSyncPlayGroups().then(response => {
                return response.json();
            }).then(groups => {
                if (!this.isSyncPlayEnabled() || !this.groupInfo) {
                    return;
                }

                const fresh = groups.find(group => group.GroupId === this.groupInfo.GroupId);
                if (fresh) {
                    this.groupInfo = fresh;
                    Events.trigger(this, 'group-update', [{ ...this.groupInfo }]);
                }
            }).catch(error => {
                console.debug('[SyncPlay] group info refresh failed:', error);
            });
        }, 300);
    }

    /**
     * Enables SyncPlay.
     * @param {Object} apiClient The ApiClient.
     * @param {Object} groupInfo The joined group's info.
     * @param {boolean} showMessage Display message.
     */
    enableSyncPlay(apiClient, groupInfo, showMessage = false) {
        // The GroupJoined update reaches every websocket of the session;
        // only the leading tab may act on it.
        if (!TabCoordinator.isLeader()) {
            console.warn('[SyncPlay] ignoring enable: another tab owns SyncPlay.');
            return;
        }

        if (this.isSyncPlayEnabled()) {
            if (groupInfo.GroupId === this.groupInfo.GroupId) {
                console.debug(`SyncPlay enableSyncPlay: group ${this.groupInfo.GroupId} already joined.`);
                return;
            } else {
                console.warn(`SyncPlay enableSyncPlay: switching from group ${this.groupInfo.GroupId} to group ${groupInfo.GroupId}.`);
                this.disableSyncPlay(false);
            }

            showMessage = false;
        }

        this.groupInfo = groupInfo;
        try {
            localStorage.setItem('syncplay.lastGroupId', groupInfo.GroupId);
        } catch (e) {
            console.warn('[SyncPlay] could not remember group id:', e);
        }

        this.syncPlayEnabledAt = groupInfo.LastUpdatedAt;
        this.playerWrapper.bindToPlayer();

        Events.trigger(this, 'enabled', [true]);

        // Wait for time sync to be ready.
        Helper.waitForEventOnce(this.timeSyncCore, 'time-sync-server-update').then(() => {
            this.syncPlayReady = true;
            this.processCommand(this.queuedCommand, apiClient);
            this.queuedCommand = null;
        });

        this.syncPlayReady = false;
        this.followingGroupPlayback = true;

        this.timeSyncCore.forceUpdate();

        if (showMessage) {
            toast(globalize.translate('MessageSyncPlayEnabled'));
        }
    }

    /**
     * Disables SyncPlay.
     * @param {boolean} showMessage Display message.
     */
    disableSyncPlay(showMessage = false) {
        try {
            localStorage.removeItem('syncplay.lastGroupId');
        } catch (e) {
            console.warn('[SyncPlay] could not clear remembered group id:', e);
        }

        this.syncPlayEnabledAt = null;
        this.syncPlayReady = false;
        this.followingGroupPlayback = true;
        this.lastPlaybackCommand = null;
        this.queuedCommand = null;
        this.playbackCore.syncEnabled = false;
        Events.trigger(this, 'enabled', [false]);
        this.playerWrapper.unbindFromPlayer();

        if (showMessage) {
            toast(globalize.translate('MessageSyncPlayDisabled'));
        }
    }

    /**
     * Gets SyncPlay status.
     * @returns {boolean} _true_ if user joined a group, _false_ otherwise.
     */
    isSyncPlayEnabled() {
        return this.syncPlayEnabledAt !== null;
    }

    /**
     * Gets the group information.
     * @returns {Object} The group information, null if SyncPlay is disabled.
     */
    getGroupInfo() {
        return this.groupInfo;
    }

    /**
     * Gets SyncPlay stats.
     * @returns {Object} The SyncPlay stats.
     */
    getStats() {
        return {
            TimeSyncDevice: this.timeSyncCore.getActiveDeviceName(),
            TimeSyncOffset: this.timeSyncCore.getTimeOffset().toFixed(2),
            PlaybackDiff: this.playbackCore.playbackDiffMillis.toFixed(2),
            SyncMethod: this.syncMethod
        };
    }

    /**
     * Gets playback status.
     * @returns {boolean} Whether a player is active.
     */
    isPlaybackActive() {
        return this.playerWrapper.isPlaybackActive();
    }

    /**
     * Whether the player is remotely self-managed.
     * @returns {boolean} _true_ if the player is remotely self-managed, _false_ otherwise.
     */
    isRemote() {
        return this.playerWrapper.isRemote();
    }

    /**
     * Checks if playlist is empty.
     * @returns {boolean} _true_ if playlist is empty, _false_ otherwise.
     */
    isPlaylistEmpty() {
        return this.queueCore.isPlaylistEmpty();
    }

    /**
     * Checks if playback is unpaused.
     * @returns {boolean} _true_ if media is playing, _false_ otherwise.
     */
    isPlaying() {
        if (!this.lastPlaybackCommand) {
            return false;
        } else {
            return this.lastPlaybackCommand.Command === 'Unpause';
        }
    }

    /**
     * Emits an event to update the SyncPlay status icon.
     */
    showSyncIcon(syncMethod) {
        this.syncMethod = syncMethod;
        Events.trigger(this, 'syncing', [true, this.syncMethod]);
    }

    /**
     * Emits an event to clear the SyncPlay status icon.
     */
    clearSyncIcon() {
        this.syncMethod = 'None';
        Events.trigger(this, 'syncing', [false, this.syncMethod]);
    }
}

export default Manager;
