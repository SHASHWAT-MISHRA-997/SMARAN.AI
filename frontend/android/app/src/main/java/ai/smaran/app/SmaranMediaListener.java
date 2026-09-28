package ai.smaran.app;

import android.service.notification.NotificationListenerService;

/**
 * The key Android asks for before one app may press another's play button.
 *
 * Spotify has no media-button receiver: it takes play, pause and next only
 * through its media session. Android lets an app reach other apps' sessions
 * (MediaSessionManager.getActiveSessions) only if the person has turned on
 * notification access for it, and this empty service is what that switch
 * is attached to. It reads no notifications - nothing is overridden - and it
 * keeps and sends nothing. Without it, "play" said to SMARAN went to YouTube
 * while Spotify, the app actually in use, stayed paused.
 */
public class SmaranMediaListener extends NotificationListenerService { }
