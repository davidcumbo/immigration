// Thin re-export: the shell used to live only here, and is now shared as
// src/components/ui/Modal.tsx so non-Community-Management dialogs (calendar
// export, etc.) can use the exact same overlay instead of a second one.
// Kept under this name so the six existing call sites need no change.
export { Modal as CommunityModal } from '../ui/Modal';
