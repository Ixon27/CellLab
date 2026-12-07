#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#import <objc/runtime.h>
#include <node_api.h>

#include <algorithm>
#include <cmath>
#include <cstring>

// Only public setters are needed; do not link against the macOS 26 class.
@protocol CellLabGlassStyle
@property CGFloat cornerRadius;
@property NSInteger style;
@property(copy) NSColor* tintColor;
@end

namespace {

NSView* IgnoreGlassHit(id, SEL, NSPoint) { return nil; }

Class GlassClass() {
  if (@available(macOS 26.0, *)) {
    static Class glass = []() -> Class {
      Class effect = NSClassFromString(@"NSGlassEffectView");
      if (!effect || ![effect instancesRespondToSelector:@selector(setCornerRadius:)] ||
          ![effect instancesRespondToSelector:@selector(setStyle:)] ||
          ![effect instancesRespondToSelector:@selector(setTintColor:)]) return Nil;
      Class view = objc_allocateClassPair(effect, "CellLabGlassView", 0);
      if (!view) return Nil;
      SEL hitTest = @selector(hitTest:);
      Method method = class_getInstanceMethod([NSView class], hitTest);
      if (!class_addMethod(view, hitTest, reinterpret_cast<IMP>(&IgnoreGlassHit),
                           method_getTypeEncoding(method))) {
        objc_disposeClassPair(view);
        return Nil;
      }
      objc_registerClassPair(view);
      return view;
    }();
    return glass;
  }
  return Nil;
}

napi_value Boolean(napi_env env, bool value) {
  napi_value result;
  napi_get_boolean(env, value, &result);
  return result;
}

NSView* WindowContent(napi_env env, napi_value arg) {
  bool isBuffer;
  void* bytes;
  size_t length;
  if (napi_is_buffer(env, arg, &isBuffer) != napi_ok || !isBuffer ||
      napi_get_buffer_info(env, arg, &bytes, &length) != napi_ok ||
      length != sizeof(void*)) return nil;
  const void* pointer;
  std::memcpy(&pointer, bytes, sizeof(pointer));
  // Electron supplies an NSView pointer. Match by identity without messaging it.
  if (pointer) {
    for (NSWindow* window in NSApp.windows) {
      NSView* root = window.contentView;
      if ((__bridge const void*)root == pointer) return root;
    }
  }
  return nil;
}

napi_value IsSupported(napi_env env, napi_callback_info) {
  return Boolean(env, [NSThread isMainThread] && GlassClass() != Nil);
}

napi_value SetBackdrop(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value argv[3];
  bool dark;
  if (![NSThread isMainThread] || !GlassClass() ||
      napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr) != napi_ok || argc != 2 ||
      napi_get_value_bool(env, argv[1], &dark) != napi_ok) return Boolean(env, false);
  NSView* root = WindowContent(env, argv[0]);
  if (!root) return Boolean(env, false);

  NSColor* fill = dark ? [NSColor colorWithSRGBRed:21/255.0 green:25/255.0 blue:35/255.0 alpha:1]
                       : [NSColor colorWithSRGBRed:237/255.0 green:242/255.0 blue:250/255.0 alpha:1];
  // Chromium's alpha reveals only the app's own opaque surface, never the desktop.
  root.window.backgroundColor = fill;
  root.window.opaque = YES;
  root.layer.backgroundColor = fill.CGColor;
  return Boolean(env, true);
}

struct Shape {
  bool requested = false;
  NSRect frame = NSZeroRect;
  CGFloat radius = 0;
};

bool ReadShape(napi_env env, napi_value value, NSView* root, Shape& shape) {
  napi_valuetype type;
  if (napi_typeof(env, value, &type) != napi_ok) return false;
  if (type == napi_null) return true;
  uint32_t length;
  if (napi_get_array_length(env, value, &length) != napi_ok || length != 5) return false;

  double points[5];
  for (uint32_t i = 0; i < length; ++i) {
    napi_value number;
    if (napi_get_element(env, value, i, &number) != napi_ok ||
        napi_get_value_double(env, number, &points[i]) != napi_ok ||
        !std::isfinite(points[i])) return false;
  }
  const auto& [x, y, width, height, radius] = points;
  if (width <= 0 || height <= 0 || radius < 0) return false;
  shape.requested = true;

  const NSRect bounds = root.bounds;
  const CGFloat left = std::max(0.0, x);
  const CGFloat top = std::max(0.0, y);
  const CGFloat clippedWidth = std::min(NSWidth(bounds), x + width) - left;
  const CGFloat clippedHeight = std::min(NSHeight(bounds), y + height) - top;
  if (clippedWidth <= 0 || clippedHeight <= 0) return true;
  const CGFloat originY = root.isFlipped ? NSMinY(bounds) + top : NSMaxY(bounds) - top - clippedHeight;
  shape.frame = NSMakeRect(NSMinX(bounds) + left, originY, clippedWidth, clippedHeight);
  shape.radius = std::min(radius, std::min(clippedWidth, clippedHeight) / 2);
  return true;
}

// Positional ABI: sidebar, toolbar, sections. Each address is a distinct key.
char slotKeys[3];

bool UpdateShape(NSView* root, const void* key, const Shape& region) {
  NSView<CellLabGlassStyle>* shape = objc_getAssociatedObject(root, key);
  if (NSIsEmptyRect(region.frame)) {
    if (shape) {
      [shape removeFromSuperview];
      objc_setAssociatedObject(root, key, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    }
    return !region.requested;
  }

  if (!shape) {
    shape = [[GlassClass() alloc] initWithFrame:region.frame];
    if (!shape) return false;
    shape.wantsLayer = YES;
    shape.style = 0;  // NSGlassEffectViewStyleRegular.
    shape.cornerRadius = region.radius;
    if (key == &slotKeys[0]) {
      shape.tintColor = [NSColor colorWithName:nil dynamicProvider:^NSColor*(NSAppearance* appearance) {
        bool dark = [[appearance bestMatchFromAppearancesWithNames:@[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]]
            isEqualToString:NSAppearanceNameDarkAqua];
        return dark ? [NSColor colorWithSRGBRed:0.22 green:0.27 blue:0.36 alpha:0.32]
                    : [NSColor colorWithSRGBRed:0.72 green:0.79 blue:0.89 alpha:0.34];
      }];
    }
    // Direct glass subviews stay behind Chromium's compositor when it reorders content.
    [root addSubview:shape positioned:NSWindowBelow relativeTo:nil];
    objc_setAssociatedObject(root, key, shape, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  } else {
    if (!NSEqualRects(shape.frame, region.frame)) shape.frame = region.frame;
    if (shape.cornerRadius != region.radius) shape.cornerRadius = region.radius;
  }
  return shape.superview == root;
}

napi_value SetShapes(napi_env env, napi_callback_info info) {
  size_t argc = 5;
  napi_value argv[5];
  if (![NSThread isMainThread] || !GlassClass() ||
      napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr) != napi_ok || argc != 4) {
    return Boolean(env, false);
  }
  NSView* root = WindowContent(env, argv[0]);
  if (!root) return Boolean(env, false);
  Shape regions[3];
  for (size_t i = 0; i < 3; ++i) {
    if (!ReadShape(env, argv[i + 1], root, regions[i])) return Boolean(env, false);
  }
  bool applied = true;
  bool requested = false;
  for (size_t i = 0; i < 3; ++i) {
    if (!UpdateShape(root, &slotKeys[i], regions[i])) applied = false;
    requested |= regions[i].requested;
  }
  // The renderer only removes its fallback if every supplied shape was applied.
  return Boolean(env, applied && requested);
}

}  // namespace

NAPI_MODULE_INIT() {
  const napi_property_descriptor methods[] = {
      {"isSupported", nullptr, IsSupported, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"setBackdrop", nullptr, SetBackdrop, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"setShapes", nullptr, SetShapes, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, sizeof(methods) / sizeof(methods[0]), methods);
  return exports;
}
