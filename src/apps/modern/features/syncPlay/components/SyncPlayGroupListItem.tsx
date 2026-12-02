import type { SvgIconComponent } from '@mui/icons-material';
import AvatarGroup from '@mui/material/AvatarGroup';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import React, { type FC } from 'react';

import UserAvatar from 'components/UserAvatar';
import globalize from 'lib/globalize';
import { useUsers } from 'hooks/useUsers';
import { formatGroupMembers, formatTicks, type ExtendedGroupInfoDto } from 'types/syncPlay';

const formatGroupStateLocalized = (state: string | undefined) => {
    switch (state) {
        case 'Playing': return globalize.translate('LabelSyncPlayStatePlaying');
        case 'Paused': return globalize.translate('LabelSyncPlayStatePaused');
        case 'Waiting': return globalize.translate('LabelSyncPlayStateWaiting');
        default: return globalize.translate('LabelSyncPlayStateIdle');
    }
};

interface ButtonProps {
    onClick: () => void
    tooltip?: string
    Icon: SvgIconComponent
}

interface SyncPlayGroupListItemProps {
    group: ExtendedGroupInfoDto
    button: ButtonProps
}

const SyncPlayGroupListItem: FC<SyncPlayGroupListItemProps> = ({
    group: currentGroup,
    button: {
        onClick,
        tooltip,
        Icon: ButtonIcon
    }
}) => {
    const { data: users } = useUsers();
    const media = currentGroup?.PlayingItemName ?
        `${currentGroup.PlayingItemName} (${formatTicks(currentGroup.CurrentPositionTicks)})` :
        globalize.translate('LabelSyncPlayNoMedia');

    return (
        <Stack
            spacing={1}
            sx={{
                flexGrow: 1
            }}
        >
            <Stack
                direction='row'
                alignItems='center'
                spacing={1}
            >
                <Box sx={{ lineHeight: 1.35, flexGrow: 1 }}>
                    {currentGroup?.GroupName}
                </Box>
                <Chip
                    size='small'
                    label={formatGroupStateLocalized(currentGroup?.State)}
                />
            </Stack>
            <Typography
                variant='body2'
                color='text.secondary'
                noWrap
            >
                {media}
                {' — '}
                {formatGroupMembers(currentGroup).join(', ')}
            </Typography>
            <Stack
                direction='row'
                alignItems='center'
                spacing={4}
            >
                <AvatarGroup
                    sx={{
                        flexGrow: 1,
                        justifyContent: 'flex-end'
                    }}
                >
                    {currentGroup?.Participants?.map(participantName => {
                        const participant = users?.find(u => u.Name === participantName);
                        return participant ? (
                            <UserAvatar
                                key={participant.Id}
                                user={participant}
                                size={32}
                            />
                        ) : null;
                    })}
                </AvatarGroup>
                <Tooltip
                    title={tooltip}
                >
                    <IconButton
                        onClick={onClick}
                    >
                        <ButtonIcon />
                    </IconButton>
                </Tooltip>
            </Stack>
        </Stack>
    );
};

export default SyncPlayGroupListItem;
