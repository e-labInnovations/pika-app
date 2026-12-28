import { reportPushOpened } from "../lib/push";
import { splitOpenTag } from "../lib/push-decide";

/**
 * Every link that opens the app passes through here (expo-router native intent). A tapped
 * server push carries its push-log id (`?pikaPush=<id>`, PikaPush.kt): report the open and
 * route to the link without it.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const { path: clean, logId } = splitOpenTag(path);
    if (logId) void reportPushOpened(logId);
    return clean;
  } catch {
    return path;
  }
}
