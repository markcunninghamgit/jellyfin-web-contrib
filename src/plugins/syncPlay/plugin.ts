import { playbackManager } from 'components/playback/playbackmanager';
import { PluginType } from 'constants/pluginType';
import globalize from 'lib/globalize';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import toast from 'components/toast/toast';
import type { Plugin } from 'types/plugin';
import Events from 'utils/events';

import SyncPlay from './core';
import SyncPlayNoActivePlayer from './ui/players/NoActivePlayer';
import SyncPlayHtmlVideoPlayer from './ui/players/HtmlVideoPlayer';
import SyncPlayHtmlAudioPlayer from './ui/players/HtmlAudioPlayer';

// Self-installs the persistent group banner (legacy layout).
import './ui/groupBanner';

class SyncPlayPlugin implements Plugin {
    name: string;
    id: string;
    type: string;
    priority: number;
    instance: typeof SyncPlay;

    constructor() {
        this.name = 'SyncPlay Plugin';
        this.id = 'syncplay';
        // NOTE: This should probably be a "mediaplayer" so the playback manager can handle playback logic, but
        // SyncPlay needs refactored so it does not have an independent playback manager.
        this.type = PluginType.SyncPlay;
        this.priority = 1;

        this.instance = SyncPlay;

        this.init();
    }

    init() {
        // Register player wrappers.
        SyncPlay.PlayerFactory.setDefaultWrapper(SyncPlayNoActivePlayer);
        SyncPlay.PlayerFactory.registerWrapper(SyncPlayHtmlVideoPlayer);
        SyncPlay.PlayerFactory.registerWrapper(SyncPlayHtmlAudioPlayer);

        // Listen for player changes.
        Events.on(playbackManager, 'playerchange', (_, newPlayer) => {
            SyncPlay.Manager.onPlayerChange(newPlayer);
        });

        // Tab leadership: all tabs of this browser are one session to the
        // server, so only the leading tab may run SyncPlay. Start competing
        // for the leadership lock before any SyncPlay activity; followers
        // render the leader's announced state and can take over.
        SyncPlay.TabCoordinator.setStateProvider(() => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const groupInfo = SyncPlay.Manager.getGroupInfo() as any;
            return {
                enabled: SyncPlay.Manager.isSyncPlayEnabled(),
                groupName: groupInfo?.GroupName,
                playingItemName: groupInfo?.PlayingItemName,
                state: groupInfo?.State,
                isPlaying: SyncPlay.Manager.isPlaying()
            };
        });
        Events.on(SyncPlay.TabCoordinator, 'leadership-change', (_, isLeader) => {
            if (isLeader) {
                // Adopt the session's membership (e.g. after the previous
                // owner tab closed or abdicated); the server-side quiet
                // restore rejoins without disturbing the group.
                const apiClient = ServerConnections.currentApiClient();
                if (apiClient) SyncPlay.Manager.adoptExistingMembership(apiClient);
            } else if (SyncPlay.Manager.isSyncPlayEnabled()) {
                console.debug('[SyncPlay] abdicated to another tab; stopping SyncPlay here');
                SyncPlay.Manager.disableSyncPlay(false);
            }
        });
        SyncPlay.TabCoordinator.init();

        // Start SyncPlay.
        const apiClient = ServerConnections.currentApiClient();
        if (apiClient) {
            SyncPlay.Manager.init(apiClient);
            if (SyncPlay.TabCoordinator.isLeader()) {
                SyncPlay.Manager.adoptExistingMembership(apiClient);
            }
        }

        // FIXME: Multiple apiClients?
        Events.on(ServerConnections, 'apiclientcreated', (_, newApiClient) => {
            SyncPlay.Manager.init(newApiClient);
            if (SyncPlay.TabCoordinator.isLeader()) {
                SyncPlay.Manager.adoptExistingMembership(newApiClient);
            }
        });
        Events.on(ServerConnections, 'localusersignedin', () => {
            const currentApiClient = ServerConnections.currentApiClient();
            SyncPlay.Manager.updateApiClient(currentApiClient);
            if (currentApiClient) SyncPlay.Manager.adoptExistingMembership(currentApiClient);
        });
        Events.on(ServerConnections, 'localusersignedout', () => SyncPlay.Manager.updateApiClient(ServerConnections.currentApiClient()));

        // Auto-resume: when this member's media ended but the group is still
        // playing (e.g. the queue was reset by someone else while our media
        // had already ended), rejoin group playback instead of leaving the
        // member stranded with no player and no indication the group moved on.
        let lastAutoResumeAt = 0;
        Events.on(SyncPlay.Manager, 'playbackstop', (_, stopInfo) => {
            if (!stopInfo?.SyncPlayMediaEnded) return;
            if (!SyncPlay.Manager.isSyncPlayEnabled()) return;
            if (!SyncPlay.Manager.isPlaying()) return; // group ended too: nothing to resume
            if (!SyncPlay.Manager.isFollowingGroupPlayback()) return; // deliberately halted
            const now = Date.now();
            if (now - lastAutoResumeAt < 30000) return; // cooldown: never loop
            lastAutoResumeAt = now;

            const currentApiClient = ServerConnections.currentApiClient();
            if (!currentApiClient) return;

            console.debug('[SyncPlay] media ended while group is still playing; resuming group playback');
            toast(globalize.translate('MessageSyncPlayAutoResume'));
            SyncPlay.Manager.resumeGroupPlayback(currentApiClient);
        });
    }
}

export default SyncPlayPlugin;
