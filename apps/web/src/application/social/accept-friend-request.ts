/**
 * Accept friend request use case
 */

import type { SocialRepository } from '@/domain/social/ports';
import type { Result } from '@/domain/shared/result';
import type { Logger } from '@/domain/shared/logger';
import { failure, success } from '@/domain/shared/result';
import type { Clock } from '@/domain/shared/clock';
import type { AclManager } from '@/data/acl/acl-manager';

interface AcceptFriendRequestInput {
  requestId: string;
  fromWebId: string;
}

interface AcceptFriendRequestDeps {
  socialRepository: SocialRepository;
  aclManager: AclManager;
  logger: Logger;
  clock: Clock;
  currentWebId: string;
}

export const createAcceptFriendRequestUseCase = (deps: AcceptFriendRequestDeps) => {
  return async (input: AcceptFriendRequestInput): Promise<Result<void>> => {
    deps.logger.info('Accepting follow request (non-mutual flow)', { fromWebId: input.fromWebId });

    // NON-MUTUAL FLOW: Don't save connection to acceptor's (B) pod
    // Only the requester (A) will have the connection record after acceptance
    // B grants ACL access but doesn't track A as follower in connections.ttl

    // Grant read access to social/shared/ folder for the follower
    deps.logger.info('Granting ACL read access to social/shared/', { followerWebId: input.fromWebId });
    const aclResult = await deps.aclManager.grantSharedFolderAccess(input.fromWebId);
    
    if (!aclResult.ok) {
      deps.logger.error('Failed to grant ACL access', new Error(aclResult.error.message));
      return failure(aclResult.error);
    }

    // Send acceptance notification back to sender's inbox
    // This will trigger the sender to update their pending connection to accepted
    deps.logger.info('Sending acceptance notification to requester', { toWebId: input.fromWebId });
    const acceptResult = await deps.socialRepository.sendAcceptanceNotification(input.fromWebId, deps.currentWebId);
    if (!acceptResult.ok) {
      deps.logger.warn('Failed to send acceptance notification', { error: acceptResult.error });
      // Continue - ACL is already granted
    }

    // Delete the notification from inbox
    deps.logger.info('Deleting inbox notification', { requestId: input.requestId });
    const deleteResult = await deps.socialRepository.deleteInboxNotification(input.requestId);
    if (!deleteResult.ok) {
      deps.logger.warn('Failed to delete notification, but request was accepted', {
        error: deleteResult.error
      });
    }

    deps.logger.info('Follow request accepted (non-mutual)', { 
      follower: input.fromWebId,
      following: deps.currentWebId,
      note: 'Follower can now read shared activities, but reverse connection not created'
    });
    return success(undefined);
  };
};
