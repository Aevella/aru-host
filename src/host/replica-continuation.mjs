const MAX_CONTINUED_DELIVERIES = 24;

// While the phone has not uploaded a replica that includes the Host's own
// earlier deliveries (it may be offline for hours), the next turn continues
// from them instead of from a context where they never happened. They carry
// the id the phone imports them under, so the phone still appends each
// delivery right after the previous one.
export function replicaContinuingOwnDeliveries(replica, rule, records) {
  if (!rule.conversationId) return replica;
  const pending = records.continuation(replica.sourceCollaboratorId, replica.epoch, rule.conversationId, MAX_CONTINUED_DELIVERIES)
    .filter(delivery => !deliveryReflectedInReplica(delivery, replica.revision));
  pending.sort((a, b) => a.createdAt - b.createdAt);
  if (pending.length === 0) return replica;
  return {
    ...replica,
    conversations: replica.conversations.map((conversation) => {
      if (conversation.conversationId !== rule.conversationId) return conversation;
      const known = new Set(conversation.messages.map((message) => message.messageId));
      const continued = pending
        .map((delivery) => ({
          messageId: `hostmessage_${delivery.deliveryId}`,
          role: "assistant",
          content: delivery.assistantContent,
          createdAt: delivery.createdAt,
          updatedAt: delivery.createdAt,
        }))
        .filter((message) => !known.has(message.messageId));
      if (continued.length === 0) return conversation;
      const messages = [...conversation.messages, ...continued];
      return { ...conversation, messages, baseMessageId: messages.at(-1).messageId };
    }),
  };
}

export function deliveryReflectedInReplica(delivery, revision) {
  // Deliveries recorded before replicaRevision existed fall back to acknowledgement.
  if (Number.isSafeInteger(delivery.replicaRevision)) return revision > delivery.replicaRevision;
  return Boolean(delivery.acknowledgedAt);
}
