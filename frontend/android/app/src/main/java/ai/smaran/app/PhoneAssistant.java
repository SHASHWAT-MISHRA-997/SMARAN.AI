package ai.smaran.app;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.util.function.Consumer;

/** Single approval state shared by foreground and background voice. Never follows a model's actions. */
final class PhoneAssistant {
    static final class Reply {
        final boolean handled, awaiting; final String spoken;
        Reply(boolean h,String s,boolean a) { handled=h; spoken=s; awaiting=a; }
    }
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static Runnable pending;
    private static long expires;
    private static Consumer<Reply> receiver;
    private static boolean busy;
    private static long generation;
    private static DeviceActions.Command followUp;
    static void clear() { pending=null; receiver=null; busy=false; followUp=null; generation++; }
    private static void reply(String text,boolean again) { busy=false; if(receiver!=null) receiver.accept(new Reply(true,text,again)); }
    private static void ask(String text,Runnable work) {
        pending=work; expires=System.currentTimeMillis()+60000; reply(text+" Say yes or no.",true);
    }
    static void process(Context context,String said,boolean background,Consumer<Reply> done) {
        if (busy) { done.accept(new Reply(true,"Please wait for the current request, or stop voice to cancel.",false)); return; }
        receiver=done;
        final long turn=generation;
        if (pending!=null) {
            Runnable work=pending; pending=null;
            if(System.currentTimeMillis()>expires) { reply("That permission request expired. Please ask again.",false); return; }
            if(PhoneRequest.yes(said)) { work.run(); return; }
            if(PhoneRequest.no(said)) { reply("Cancelled. Nothing was changed or shared.",false); return; }
            reply("I did not hear a clear yes. Cancelled; please ask again.",false); return;
        }
        PhoneRequest request=PhoneRequest.parse(said);
        if(request!=null) {
            ScreenAccess.Scene scene=ScreenAccess.current();
            if(scene==null) { reply("I cannot see another app on this display. Enable optional Phone actions in Voice settings, open the app you want help with, and ask again. I have not viewed your screen.",false); return; }
            if(ScreenAccess.sensitive(scene)) { reply("This screen may contain credentials or security information. I will not read or control it.",false); return; }
            if(request.action.equals("screen")) {
                if(VoiceAI.key.isEmpty()) { reply("Select Gemini, OpenRouter, Groq or Cohere in Model Hub before sharing a screen.",false); return; }
                ask("May I capture this screen in "+scene.pkg+" once and send it to your selected provider, "+VoiceAI.provider+", to answer your question? It may include private messages or photos. It is not saved as screen history.", () -> {
                    busy=true;
                    ScreenAccess.capture(scene,jpeg -> {
                        if(turn!=generation) return;
                        if(jpeg==null) { reply("Screen capture was unavailable, protected, or the app changed. Nothing was shared.",false); return; }
                        VoiceAI.reply(said,jpeg,text -> main.post(() -> { if(turn==generation) reply(text,false); }));
                    }); });
                return;
            }
            if(request.action.equals("send")) {
                // Never infer recipient or content from a previous screen. The user reviews and sends.
                reply("Please review the recipient and draft and press Send yourself. I can prepare text after your permission, but will not send a message to an unverified recipient.",false); return;
            }
            if(request.action.equals("tap") && PhoneRequest.blockedLabel(request.value)) { reply("That control may send, pay, delete or change permissions. Please use it yourself.",false); return; }
            ask("May I "+(request.action.equals("type")?"replace the visible text field with this draft: "+request.value:request.action+" "+request.value)+" in "+scene.pkg+"?", () -> reply(ScreenAccess.act(scene,request.action,request.value),false));
            return;
        }
        DeviceActions.Command parsed = followUp != null ? DeviceActions.answer(followUp,said) : null;
        followUp=null;
        if(parsed==null) parsed=DeviceActions.detect(said);
        final DeviceActions.Command command=parsed;
        if(command!=null) {
            if(command.action.equals("ask")) { followUp=command; reply(command.argument,true); return; }
            if(command.action.equals("cancelled")) { reply("Cancelled.",false); return; }
            ask("May I carry out your phone command: "+said+"?",() -> reply(DeviceActions.perform(context,command),false));
            return;
        }
        if(said.toLowerCase(java.util.Locale.ROOT).matches("(?s).*(open.*(?:person|message|chat)|type.*(?:message|text)|send.*message).*")) {
            reply("Please name the exact visible label, for example tap quote Contact name quote, or type quote your draft quote. I will ask permission first.",false); return;
        }
        if(!background) { done.accept(new Reply(false,"",false)); return; }
        busy=true;
        VoiceAI.reply(said,null,text -> main.post(() -> { if(turn==generation) reply(text,false); }));
    }
}
