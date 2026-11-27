/** Shape sent to the signed-in user about their own account. */
export const formatUser = (user) => ({
  id: user._id,
  username: user.username,
  email: user.email,
  phone: user.phone,
  role: user.role,
  primaryLocality: user.primaryLocality,
  localityChangesUsed: user.localityChangesUsed,
  maxLocalityChanges: user.maxLocalityChanges,
  authorityDepartment: user.authorityDepartment,
  badgeId: user.badgeId,
  volunteerType: user.volunteerType,
  organizationName: user.organizationName,
  hasCredential: user.hasCredential,
  approvalStatus: user.role === 'citizen' || user.role === 'admin' ? 'approved' : user.approvalStatus,
  isVerifiedPartner: user.role === 'volunteer' && user.approvalStatus === 'approved',
  isEmailVerified: user.isEmailVerified !== false,
  bookmarks: (user.bookmarks || []).map(String),
  readNotifications: user.readNotifications || [],
  preferences: user.preferences,
  serviceArea: user.serviceArea || [],
});

/**
 * Remove internal fields. Contact addresses and other people's ids are not exposed
 * to visitors who are not signed in.
 */
export const formatComplaint = (doc, viewer) => {
  const c = doc.toObject ? doc.toObject() : { ...doc };
  const uid = viewer ? String(viewer._id) : '';
  const votes = c.resolutionVotes || [];
  delete c.resolutionVotes;
  delete c.clientRequestId;
  delete c.forwardEmailMessageId;
  delete c.emailAttempts;
  delete c.emailLastAttemptAt;
  delete c.__v;
  c.votes = {
    works: votes.filter((v) => v.works).length,
    notWorks: votes.filter((v) => !v.works).length,
    mine: votes.find((v) => String(v.user) === uid)?.works ?? null,
  };
  if (!viewer) {
    const count = (c.supporters || []).length;
    c.supporters = Array.from({ length: count }, (_, i) => `anonymous-${i}`);
    c.thread = (c.thread || []).map(({ author, ...entry }) => entry);
    delete c.forwardedToEmail;
    delete c.resolvedBy;
    if (c.createdBy) c.createdBy = { username: c.createdBy.username };
  }
  return c;
};
