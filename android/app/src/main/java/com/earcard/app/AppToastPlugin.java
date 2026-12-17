package com.earcard.app;

import android.widget.Toast;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** 系统 Toast：底部浮出、无需页面控件，WebView 内也能用。 */
@CapacitorPlugin(name = "AppToast")
public class AppToastPlugin extends Plugin {

    @PluginMethod
    public void show(PluginCall call) {
        final String text = call.getString("text", "");
        final int duration = call.getInt("duration", 1);
        if (text == null || text.isEmpty()) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> Toast.makeText(getContext(), text, duration).show());
        call.resolve();
    }
}
