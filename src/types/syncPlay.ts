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
};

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
