fn main() {
    println!("cargo::rerun-if-changed=icon.ico");
    println!("cargo::rerun-if-changed=../typescript/dist/unmark.html");
    if cfg!(windows) {
        winresource::WindowsResource::new()
            .set_icon("icon.ico")
            .set("ProductName", "unmark")
            .set("FileDescription", "unmark")
            .compile()
            .expect("the icon can be embedded");
    }
}
