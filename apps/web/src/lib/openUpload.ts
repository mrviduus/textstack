/** The header's UploadButton owns the upload dialog and listens for this event. */
export const OPEN_UPLOAD_EVENT = 'textstack:open-upload'

/** Open the upload dialog from anywhere in the app. */
export const openUpload = () => window.dispatchEvent(new Event(OPEN_UPLOAD_EVENT))
