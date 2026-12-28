package io.github.srakim.unmark;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;

/** The unmark page as an app. */
public class MainActivity extends Activity {
  /** Never reaches the network: every request to it is answered from the app's own files. */
  private static final String HOME = "https://unmark.localhost/";
  private static final int PICK_FILES = 1;

  private ValueCallback<Uri[]> picking;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    WebView web = new WebView(this);
    web.setBackgroundColor(getColor(R.color.desk));
    web.getSettings().setJavaScriptEnabled(true);
    web.getSettings().setAllowFileAccess(false);
    web.setWebViewClient(new Pages());
    web.setWebChromeClient(new Picker());
    web.addJavascriptInterface(new Saver(), "unmarkApp");

    FrameLayout frame = new FrameLayout(this);
    frame.addView(web);
    frame.setOnApplyWindowInsetsListener(MainActivity::keepClearOfSystemBars);
    setContentView(frame);
    web.loadUrl(HOME);
  }

  private static WindowInsets keepClearOfSystemBars(View view, WindowInsets insets) {
    if (Build.VERSION.SDK_INT < 30) {
      view.setPadding(
          insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
          insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
      return insets.consumeSystemWindowInsets();
    }
    Insets edge = insets.getInsets(
        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
    view.setPadding(edge.left, edge.top, edge.right, edge.bottom);
    return WindowInsets.CONSUMED;
  }

  private void open(Intent intent) {
    try {
      startActivity(intent);
    } catch (ActivityNotFoundException e) {
      Toast.makeText(this, "No app can open this link", Toast.LENGTH_LONG).show();
    }
  }

  private class Pages extends WebViewClient {
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      if (!request.getUrl().toString().startsWith(HOME)) return null;
      try {
        if (request.getUrl().getPath().equals("/")) {
          return new WebResourceResponse("text/html", "utf-8", getAssets().open("unmark.html"));
        }
      } catch (IOException e) {
        // Falls through to an empty answer.
      }
      return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
    }

    /** Links leave the app, so nothing but the page itself ever runs in here. */
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      if (request.getUrl().toString().equals(HOME)) return false;
      if ("https".equals(request.getUrl().getScheme())) open(new Intent(Intent.ACTION_VIEW, request.getUrl()));
      return true;
    }
  }

  private class Picker extends WebChromeClient {
    @Override
    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
      if (picking != null) picking.onReceiveValue(null);
      picking = callback;
      Intent intent = new Intent(Intent.ACTION_GET_CONTENT)
          .addCategory(Intent.CATEGORY_OPENABLE)
          .setType("*/*")
          .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
      try {
        startActivityForResult(intent, PICK_FILES);
      } catch (ActivityNotFoundException e) {
        picking = null;
        return false;
      }
      return true;
    }
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    if (request != PICK_FILES || picking == null) return;
    Uri[] files = null;
    if (result == RESULT_OK && data != null) {
      if (data.getClipData() != null) {
        files = new Uri[data.getClipData().getItemCount()];
        for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
      } else if (data.getData() != null) {
        files = new Uri[] {data.getData()};
      }
    }
    picking.onReceiveValue(files);
    picking = null;
  }

  /** Lets the page save a clean image. Photos go to Pictures/unmark, SVG files to Download/unmark. */
  private class Saver {
    @JavascriptInterface
    public void save(String name, String type, String base64) {
      boolean isPhoto = !type.equals("image/svg+xml");
      Uri folder = isPhoto ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI;
      String path = (isPhoto ? "Pictures" : "Download") + "/unmark";
      ContentValues entry = new ContentValues();
      entry.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
      entry.put(MediaStore.MediaColumns.MIME_TYPE, type);
      entry.put(MediaStore.MediaColumns.RELATIVE_PATH, path);
      String message = "Saved to " + path;
      Uri file = null;
      try {
        file = getContentResolver().insert(folder, entry);
        try (OutputStream out = getContentResolver().openOutputStream(file)) {
          out.write(Base64.decode(base64, Base64.DEFAULT));
        }
      } catch (IOException | RuntimeException e) {
        if (file != null) getContentResolver().delete(file, null, null);
        message = name + " could not be saved. Check that the phone has free space.";
      }
      String text = message;
      runOnUiThread(() -> Toast.makeText(MainActivity.this, text, Toast.LENGTH_LONG).show());
    }
  }
}
