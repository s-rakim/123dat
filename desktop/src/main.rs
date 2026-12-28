//! The unmark page in a window of its own.
#![windows_subsystem = "windows"]

use std::borrow::Cow;
use std::env;
use std::error::Error;
use std::path::PathBuf;

use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoop};
use tao::window::{Window, WindowBuilder};
use wry::http::{Response, header::CONTENT_TYPE};
use wry::{NewWindowResponse, WebContext, WebView, WebViewBuilder};

/// Built by `npm install` in ../typescript.
const PAGE: &[u8] = include_bytes!("../../typescript/dist/unmark.html");

fn main() -> Result<(), Box<dyn Error>> {
    let event_loop = EventLoop::new();
    let window = open_window(&event_loop)?;
    // Without this the browser engine would put its files next to the exe.
    let mut context = WebContext::new(data_folder());
    let view = match show_page(&window, &mut context) {
        Ok(view) => view,
        Err(_) => return open_in_browser(),
    };

    event_loop.run(move |event, _, control_flow| {
        let _keep_open = (&window, &context, &view);
        *control_flow = ControlFlow::Wait;
        if let Event::WindowEvent { event: WindowEvent::CloseRequested, .. } = event {
            *control_flow = ControlFlow::Exit;
        }
    })
}

fn open_window(event_loop: &EventLoop<()>) -> Result<Window, Box<dyn Error>> {
    let mut size = LogicalSize::<f64>::new(1280.0, 840.0);
    if let Some(monitor) = event_loop.primary_monitor() {
        let screen: LogicalSize<f64> = monitor.size().to_logical(monitor.scale_factor());
        size.width = size.width.min(screen.width * 0.95);
        size.height = size.height.min(screen.height * 0.88);
    }
    let builder = WindowBuilder::new()
        .with_title("unmark")
        .with_inner_size(size)
        .with_min_inner_size(LogicalSize::new(360.0, 480.0));
    #[cfg(windows)]
    let builder = {
        use tao::dpi::PhysicalSize;
        use tao::platform::windows::{IconExtWindows, WindowBuilderExtWindows};
        use tao::window::Icon;
        builder
            .with_window_icon(Icon::from_resource(1, None).ok())
            .with_taskbar_icon(Icon::from_resource(1, Some(PhysicalSize::new(64, 64))).ok())
    };
    Ok(builder.build(event_loop)?)
}

fn show_page(window: &Window, context: &mut WebContext) -> wry::Result<WebView> {
    let builder = WebViewBuilder::new_with_web_context(context);
    #[cfg(windows)]
    let builder = match env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") {
        // The engine's own variable, used by debuggers and tests. wry would override it.
        Ok(extra) => wry::WebViewBuilderExtWindows::with_additional_browser_args(builder, extra),
        Err(_) => builder,
    };
    builder
        // Served from an address of its own, because the clipboard is off limits to loose HTML.
        .with_custom_protocol("unmark".into(), |_, _| {
            Response::builder()
                .header(CONTENT_TYPE, "text/html; charset=utf-8")
                .body(Cow::Borrowed(PAGE))
                .expect("a fixed response is valid")
        })
        .with_url("unmark://localhost/")
        .with_clipboard(true)
        .with_navigation_handler(is_own_page)
        .with_new_window_req_handler(|url, _| {
            if url.starts_with("https://") {
                let _ = open::that_detached(url);
            }
            NewWindowResponse::Deny
        })
        .build(window)
}

/// Windows shows custom addresses as http://NAME.localhost, other systems as NAME://localhost.
fn is_own_page(url: String) -> bool {
    ["http://unmark.localhost/", "unmark://localhost/", "blob:"].iter().any(|own| url.starts_with(own))
}

fn data_folder() -> Option<PathBuf> {
    env::var_os("LOCALAPPDATA").map(|folder| PathBuf::from(folder).join("unmark"))
}

/// Older PCs can lack the WebView2 engine. The page works in any browser too.
fn open_in_browser() -> Result<(), Box<dyn Error>> {
    let path = env::temp_dir().join("unmark.html");
    std::fs::write(&path, PAGE)?;
    Ok(open::that(path)?)
}
