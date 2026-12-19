// The phone header is 48 px high (#629), its buttons stay 40 px: an invisible ::after grows each tap target to 44 px.
// Neighbours sit gap-2 apart, so the grown areas don't overlap.
export const HEADER_HIT = 'relative phone:after:absolute phone:after:-inset-0.5'
