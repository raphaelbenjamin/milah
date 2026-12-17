// Non-interactive WKWebView layout probe. No window, user profile or speakers.
#import <WebKit/WebKit.h>
#import <AppKit/AppKit.h>

@interface Probe : NSObject<WKScriptMessageHandler>
@end
@implementation Probe
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    NSString *result = message.body;
    puts(result.UTF8String);
    fflush(stdout);
    if ([result hasPrefix:@"sample"]) return;
    exit([result hasPrefix:@"PASS"] ? 0 : 1);
}
@end

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc != 2) return 1;
        [NSApplication.sharedApplication setActivationPolicy:NSApplicationActivationPolicyProhibited];
        WKWebViewConfiguration *config = [WKWebViewConfiguration new];
        if (@available(macOS 14.0, *)) config.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyNone;
        config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
        [config.userContentController addScriptMessageHandler:[Probe new] name:@"result"];
        WKWebView *view = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 1440, 900) configuration:config];
        [view loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:[NSString stringWithUTF8String:argv[1]]]]];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 90 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
            NSLog(@"Reader probe timed out: %@", view.URL);
            exit(1);
        });
        [NSRunLoop.mainRunLoop run];
    }
}
