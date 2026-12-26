// Node addon with one job: keep 1 ms timers on in this process.
// Chromium drops to 15.6 ms ticks a few seconds after launch, which rounds an
// 18 ms capture interval up to 31 ms (32 fps). See README.
// Build: rustc --crate-type cdylib -O -o timer.node timer.rs
use std::ffi::c_void;

#[repr(C)]
struct PowerThrottling { version: u32, control_mask: u32, state_mask: u32 }

#[link(name = "winmm")]
extern "system" { fn timeBeginPeriod(ms: u32) -> u32; }
#[link(name = "kernel32")]
extern "system" {
    fn GetCurrentProcess() -> *mut c_void;
    fn SetProcessInformation(process: *mut c_void, class: i32, info: *const c_void, size: u32) -> i32;
}

#[no_mangle]
pub extern "C" fn node_api_module_get_api_version_v1() -> i32 { 8 }

#[no_mangle]
pub extern "C" fn napi_register_module_v1(_env: *mut c_void, exports: *mut c_void) -> *mut c_void {
    // Windows 11 ignores the request while the window is covered unless told not to.
    let keep = PowerThrottling { version: 1, control_mask: 4, state_mask: 0 };
    unsafe {
        SetProcessInformation(GetCurrentProcess(), 4, &keep as *const _ as *const c_void, 12);
        timeBeginPeriod(1);
    }
    exports
}
