export type PushSubscriptionKeys = {
  p256dh: string;
  auth: string;
};

export function createPushSubscriptionPayload(
  memberId: string,
  endpoint: string,
  keys: PushSubscriptionKeys,
) {
  return {
    member_id: memberId,
    endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
  };
}
