import { useMemo } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { useNavigate } from 'react-router'
import { PATHS, softwarePath } from '../lib/paths.js'
import {
  detailClosed,
  detailOpened,
  reminderClosed,
  sheetClosed,
  searchSet,
  sheetOpened,
  toastCleared,
} from '../store/hubSlice.js'
import {
  confirmSheet,
  enablePush,
  hideBanner,
  historyForExport,
  moreNotifications,
  previewArrival,
  readAllNotifications,
  readNotification,
  reload,
  reloadNotifications,
  removeAllNotifications,
  removeNotification,
  saveDnd,
  saveReminderMinutes,
  selectHubStore,
  selectOnlyPending,
  showReminder,
  snoozeReminder,
  toggleSetting,
} from '../store/hubThunks.js'

/** Everything a page needs from the hub — a thin layer over the Redux store.
 *    store        { live, history, notifications, notificationsMore, unread,
 *                   settings } — read it with selectors.js
 *    detail, sheet, sheetBusy, sheetError, toast, banner, remindOpen, push
 *    and the actions below. The actions keep the same identity between
 *    renders, so they are safe to use inside effects.
 *  State: store/hubSlice.js. Actions: store/hubThunks.js. Data: store/api.js. */
export function useHub() {
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const store = useSelector(selectHubStore)
  const hub = useSelector((state) => state.hub)

  const actions = useMemo(
    () => ({
      reload: (swId) => dispatch(reload(swId)),
      openSheet: (type, swId, stage, id) => dispatch(sheetOpened({ type, swId, stage, id })),
      closeSheet: () => dispatch(sheetClosed()),
      // One item in full, with its documents
      openDetail: (swId, stage, id) => dispatch(detailOpened({ swId, stage, id })),
      closeDetail: () => dispatch(detailClosed()),
      // `photo`: the live selfie, where the decision needs one
      // `inputs`: what the decision asked for besides a reason (Sales Pulse 2.0)
      confirmSheet: (reason, photo, inputs) => dispatch(confirmSheet(reason, photo, inputs)),
      clearToast: () => dispatch(toastCleared()),
      // The search in use on a software's page: (swId, words), or () to end it
      setSearch: (swId, search) => dispatch(searchSet(swId && search ? { swId, search } : null)),

      // Notifications: the first page again, the next page, and the changes
      // (each resolves to true when the server accepted it)
      reloadNotifications: () => dispatch(reloadNotifications()),
      moreNotifications: () => dispatch(moreNotifications()),
      readNotification: (id) => dispatch(readNotification(id)),
      readAllNotifications: () => dispatch(readAllNotifications()),
      removeNotification: (id) => dispatch(removeNotification(id)),
      removeAllNotifications: () => dispatch(removeAllNotifications()),

      // Every decision of one application ('' = all), for the History export
      historyForExport: (swId) => dispatch(historyForExport(swId)),
      // Do not disturb for the reminder: any of { on, daily, from, to }
      saveDnd: (change) => dispatch(saveDnd(change)),
      // How often the reminder comes, in minutes
      saveReminderMinutes: (minutes) => dispatch(saveReminderMinutes(minutes)),
      toggleSetting: (name) => dispatch(toggleSetting(name)),
      // Asks the browser for permission (if needed) and registers for push
      enablePush: () => dispatch(enablePush(true)),
      previewArrival: () => dispatch(previewArrival()),
      previewReminder: () => dispatch(showReminder(true)),

      hideBanner: () => dispatch(hideBanner()),
      // The snackbar's "open": go to the software it was about
      openBanner: () => {
        const swId = dispatch((_, getState) => getState().hub.banner?.swId)
        dispatch(hideBanner())
        if (swId) navigate(softwarePath(swId))
      },
      dismissReminder: () => dispatch(reminderClosed()),
      snoozeReminder: () => dispatch(snoozeReminder()),
      // Straight to the software if only one has something waiting
      reviewNow: () => {
        dispatch(reminderClosed())
        const only = dispatch((_, getState) => selectOnlyPending(getState()))
        navigate(only ? softwarePath(only) : PATHS.overview)
      },
    }),
    [dispatch, navigate],
  )

  return {
    store,
    detail: hub.detail,
    sheet: hub.sheet,
    sheetBusy: hub.sheetBusy,
    sheetError: hub.sheetError,
    toast: hub.toast,
    banner: hub.banner,
    remindOpen: hub.remindOpen,
    push: hub.push,
    ...actions,
  }
}
