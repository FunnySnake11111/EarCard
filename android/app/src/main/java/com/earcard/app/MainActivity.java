package com.earcard.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CardExportPlugin.class);
        registerPlugin(BackupPlugin.class);
        registerPlugin(AppToastPlugin.class);
        registerPlugin(AppIconPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onStop() {
        super.onStop();
        AppIconManager.applyPendingIfNeeded(getApplicationContext());
    }
}
