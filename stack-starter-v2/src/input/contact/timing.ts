import defaults from '../../shared/defaults.json';

export const contactTapMaxMs = defaults.gesture.contactTapMaxMs;
// Allow the release packet to arrive just after the device-side tap deadline.
export const contactSnapshotMaxAgeMs = contactTapMaxMs + 30;
