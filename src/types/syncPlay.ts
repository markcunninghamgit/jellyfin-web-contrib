import type { GroupInfoDto } from '@jellyfin/sdk/lib/generated-client/models/group-info-dto';

/**
 * One session's membership of a SyncPlay group. Membership is per session
 * (device), not per user; this fork's server exposes these in group info.
 */
export interface GroupMemberDto {
    SessionId?: string;
    UserName?: string;
    DeviceName?: string;
    /** True on the member entry belonging to the requesting session. */
    IsSelf?: boolean;
    IsBuffering?: boolean;
    IgnoreGroupWait?: boolean;
}

/**
 * GroupInfoDto as extended by this fork's server: session-level members and
 * a membership flag for the requesting session.
 */
export type ExtendedGroupInfoDto = GroupInfoDto & {
    IsMember?: boolean;
    Members?: GroupMemberDto[];
    CreatedAt?: string;
    PlayingItemId?: string;
    PlayingItemName?: string;
    CurrentPositionTicks?: number;
};

/**
 * Formats a playback position in ticks as H:MM:SS or M:SS.
 */
export function formatTicks(ticks: number | undefined): string {
    if (!Number.isFinite(ticks) || ticks! < 0) {
        return '0:00';
    }

    const totalSeconds = Math.floor(ticks! / 10000000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const paddedSeconds = String(seconds).padStart(2, '0');

    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, '0')}:${paddedSeconds}`;
    }

    return `${minutes}:${paddedSeconds}`;
}

/**
 * Formats group members as user@device labels, marking the requesting
 * session. Falls back to the plain participant list when per-session
 * members are not available.
 */
export function formatGroupMembers(group: ExtendedGroupInfoDto): string[] {
    if (group?.Members?.length) {
        return group.Members.map(member => `${member.UserName}@${member.DeviceName || '?'}${member.IsSelf ? ' (you)' : ''}`);
    }

    return group?.Participants || [];
}
