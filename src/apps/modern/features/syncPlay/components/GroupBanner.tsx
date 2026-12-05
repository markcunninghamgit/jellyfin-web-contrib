import GroupsIcon from '@mui/icons-material/Groups';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import React, { useEffect, useState } from 'react';

import { useSyncPlay } from 'apps/modern/features/syncPlay/hooks/useSyncPlay';
import globalize from 'lib/globalize';
import Events from 'utils/events';
import TabCoordinator from 'plugins/syncPlay/core/TabCoordinator';
import { getSetting } from 'plugins/syncPlay/core/Settings';
import { estimateGroupPositionTicks, formatGroupMembers, formatTicks, type ExtendedGroupInfoDto } from 'types/syncPlay';

interface LeaderState {
    enabled: boolean
    groupName?: string
    playingItemName?: string
    state?: string
    isPlaying?: boolean
}

const formatGroupStateLocalized = (state: string | undefined) => {
    switch (state) {
        case 'Playing': return globalize.translate('LabelSyncPlayStatePlaying');
        case 'Paused': return globalize.translate('LabelSyncPlayStatePaused');
        case 'Waiting': return globalize.translate('LabelSyncPlayStateWaiting');
        default: return globalize.translate('LabelSyncPlayStateIdle');
    }
};

/**
 * Persistent banner shown while the session is in a SyncPlay group.
 * Mirrors the legacy groupBanner.js (plugins/syncPlay/ui): group line plus
 * an amber waiting strip when the group is auto-paused for a member.
 */
const GroupBanner: React.FC = () => {
    const { isActive, currentGroup, syncPlay } = useSyncPlay();
    const [ liveState, setLiveState ] = useState<string | undefined>();
    const [ waitingFor, setWaitingFor ] = useState<string[] | undefined>();
    // Tab leadership: a follower tab renders the leader's announced state
    // instead of its own (it must not enable SyncPlay at all).
    const [ isLeader, setIsLeader ] = useState(TabCoordinator.isLeader());
    const [ leaderState, setLeaderState ] = useState<LeaderState | null>(TabCoordinator.getLeaderState() as LeaderState | null);
    // bannerStyle: 'theme' (default), 'accent' (fixed distinct purple) or
    // 'stock' (no banner). Read at mount; applies from the next page load.
    const [ bannerStyle ] = useState(() => getSetting('bannerStyle') || 'theme');

    useEffect(() => {
        const onLeadershipChange = (...[, leader]: [unknown, boolean]) => {
            setIsLeader(leader);
            if (leader) setLeaderState(null);
        };

        const onLeaderState = (...[, state]: [unknown, LeaderState]) => {
            setLeaderState(state);
        };

        Events.on(TabCoordinator, 'leadership-change', onLeadershipChange);
        Events.on(TabCoordinator, 'leader-state', onLeaderState);

        return () => {
            Events.off(TabCoordinator, 'leadership-change', onLeadershipChange);
            Events.off(TabCoordinator, 'leader-state', onLeaderState);
        };
    }, []);

    useEffect(() => {
        if (!syncPlay) return;

        const onStateChange = (...[, state, , waiting]: [unknown, string, unknown, string[]]) => {
            setLiveState(state);
            setWaitingFor(state === 'Waiting' ? waiting : undefined);
        };

        const onGroupUpdate = () => {
            const info = syncPlay.Manager.getGroupInfo() as ExtendedGroupInfoDto | null;
            setLiveState(info?.State);
            // A page that loads while the group is already Waiting misses the
            // state-change event; derive the waiting members from the group
            // info's buffering flags so the strip still shows.
            if (info?.State === 'Waiting' && info.Members?.length) {
                const buffering = info.Members
                    .filter(member => member.IsBuffering)
                    .map(member => `${member.UserName}@${member.DeviceName || '?'}`);
                setWaitingFor(buffering.length ? buffering : undefined);
            } else {
                setWaitingFor(undefined);
            }
        };

        Events.on(syncPlay.Manager, 'group-state-change', onStateChange);
        Events.on(syncPlay.Manager, 'group-update', onGroupUpdate);

        return () => {
            Events.off(syncPlay.Manager, 'group-state-change', onStateChange);
            Events.off(syncPlay.Manager, 'group-update', onGroupUpdate);
        };
    }, [ syncPlay ]);

    // Advance the displayed playback position once per second while playing.
    useEffect(() => {
        if (liveState !== 'Playing') return;

        const timer = setInterval(() => setClockTick((t) => t + 1), 1000);
        return () => clearInterval(timer);
    }, [ liveState ]);

    const [ clockTick, setClockTick ] = useState(0);

    // Follower tab: show what the leading tab of this session is doing.
    if (!isLeader) {
        if (!leaderState?.enabled) return null;

        const media = leaderState.playingItemName || globalize.translate('LabelSyncPlayNoMedia');

        return (
            <Box
                id='syncplay-othertab-banner'
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    paddingX: 2,
                    paddingY: 0.5,
                    backgroundColor: 'grey.700',
                    color: 'common.white'
                }}
            >
                <GroupsIcon fontSize='small' />
                <Typography
                    variant='body2'
                    sx={{
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                    }}
                >
                    {globalize.translate('LabelSyncPlayOtherTabBanner', leaderState.groupName ?? '', media)}
                </Typography>
            </Box>
        );
    }

    if (bannerStyle === 'stock') return null;
    if (!isActive || !currentGroup) return null;

    const group = currentGroup as ExtendedGroupInfoDto;
    const state = liveState || group.State;
    const media = group.PlayingItemName ?
        `${group.PlayingItemName} (${formatTicks(estimateGroupPositionTicks(group))})` :
        globalize.translate('LabelSyncPlayNoMedia');

    // clockTick forces a re-render every second while playing so the
    // estimated position in the banner advances.
    const clock = clockTick;

    return (
        <Box
            data-syncplay-clock={clock}
            sx={{
                display: 'flex',
                flexDirection: 'column'
            }}
        >
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    paddingX: 2,
                    paddingY: 0.5,
                    backgroundColor: bannerStyle === 'accent' ? '#6d4aff' : 'primary.dark',
                    color: 'primary.contrastText'
                }}
            >
                <GroupsIcon fontSize='small' />
                <Typography
                    variant='body2'
                    sx={{
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                    }}
                >
                    {group.GroupName}
                </Typography>
                <Typography
                    variant='body2'
                    sx={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        opacity: 0.85
                    }}
                >
                    {formatGroupStateLocalized(state)}
                    {' — '}
                    {media}
                    {' — '}
                    {formatGroupMembers(group).join(', ')}
                </Typography>
            </Box>
            {liveState === 'Waiting' && waitingFor && waitingFor.length > 0 && (
                <Box
                    sx={{
                        paddingX: 2,
                        paddingY: 0.5,
                        backgroundColor: 'warning.dark',
                        color: 'warning.contrastText'
                    }}
                >
                    <Typography
                        variant='body2'
                        sx={{
                            fontWeight: 600,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                        }}
                    >
                        {globalize.translate('LabelSyncPlayWaitingFor', waitingFor.join(', '))}
                    </Typography>
                </Box>
            )}
        </Box>
    );
};

export default GroupBanner;
