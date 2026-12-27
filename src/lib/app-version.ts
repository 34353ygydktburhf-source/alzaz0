import packageMetadata from "../../package.json";

/** Single source of truth for the version shown in the UI and release builds. */
export const APP_VERSION = packageMetadata.version;
