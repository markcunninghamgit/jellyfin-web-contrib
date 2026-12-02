import GroupsIcon from '@mui/icons-material/Groups';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import React, { useEffect, useState } from 'react';

import { useSyncPlay } from 'apps/modern/features/syncPlay/hooks/useSyncPlay';
import globalize from 'lib/globalize';
import Events from 'utils/events';
import { formatGroupMembers, formatTicks, type ExtendedGroupInfoDto } from 'types/syncPlay';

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
 * Mirrors the legacy groupBanner.js (plugins/syncPlay/ui).
 */
const GroupBanner: React.FC = () => {
    const { isActive, currentGroup, syncPlay } = useSyncPlay();
    const [ liveState, setLiveState ] = useState<string | undefined>();

    useEffect(() => {
        if (!syncPlay) return;

        const onStateChange = (...[, state]: [unknown, string]) => {
            setLiveState(state);
        };

        const onGroupUpdate = () => {
            const info = syncPlay.Manager.getGroupInfo() as ExtendedGroupInfoDto | null;
            setLiveState(info?.State);
        };

        Events.on(syncPlay.Manager, 'group-state-change', onStateChange);
        Events.on(syncPlay.Manager, 'group-update', onGroupUpdate);

        return () => {
            Events.off(syncPlay.Manager, 'group-state-change', onStateChange);
            Events.off(syncPlay.Manager, 'group-update', onGroupUpdate);
        };
    }, [ syncPlay ]);

    if (!isActive || !currentGroup) return null;

    const group = currentGroup as ExtendedGroupInfoDto;
    const state = liveState || group.State;
    const media = group.PlayingItemName ?
        `${group.PlayingItemName} (${formatTicks(group.CurrentPositionTicks ?? 0)})` :
        globalize.translate('LabelSyncPlayNoMedia');

    return (
        <Box
            sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                paddingX: 2,
                paddingY: 0.5,
                backgroundColor: 'primary.dark',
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
    );
};

export default GroupBanner;
