package io.github.p1umpudding.foodly;

import android.content.Intent;
import android.os.Build;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * „Artikel einsprechen“ (#837): whether speech in a language is recognized on this device right now, without any
 * download. @capgo/capacitor-speech-recognition only tells whether it could be, and its start() then downloads the model
 * first: the microphone would come on minutes later, and on Android 13 the download API doesn't exist yet
 * (src/native/speech.ts).
 */
@CapacitorPlugin(name = "OnDeviceSpeech")
public class OnDeviceSpeechPlugin extends Plugin {

    @PluginMethod
    public void installed(PluginCall call) {
        String language = call.getString("language", "");
        if (
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext())
        ) {
            answer(call, false);
            return;
        }
        // SpeechRecognizer belongs to the main thread.
        getActivity().runOnUiThread(() -> check(call, language));
    }

    private void check(PluginCall call, String language) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        SpeechRecognizer recognizer = null;
        try {
            recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            final SpeechRecognizer checker = recognizer;
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
            checker.checkRecognitionSupport(
                intent,
                getContext().getMainExecutor(),
                new RecognitionSupportCallback() {
                    @Override
                    public void onSupportResult(RecognitionSupport support) {
                        boolean installed = false;
                        for (String tag : support.getInstalledOnDeviceLanguages()) {
                            if (tag.replace('_', '-').equalsIgnoreCase(language)) installed = true;
                        }
                        checker.destroy();
                        answer(call, installed);
                    }

                    @Override
                    public void onError(int error) {
                        checker.destroy();
                        answer(call, false);
                    }
                }
            );
        } catch (RuntimeException e) {
            if (recognizer != null) recognizer.destroy();
            answer(call, false);
        }
    }

    private static void answer(PluginCall call, boolean installed) {
        call.resolve(new JSObject().put("installed", installed));
    }
}
