import { createContext, useContext } from 'react'

// Any admin request may meet 403 ADMIN_ONLY (the role moved while the page was open); the page then shows NotFound
// instead of an error, from a list as from a dialog.
export const AdminOnlyContext = createContext<(e: unknown) => void>(() => {})

export const useReportAdminOnly = () => useContext(AdminOnlyContext)
