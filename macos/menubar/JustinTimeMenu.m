#import <Cocoa/Cocoa.h>

static NSString * const kCheckInDefaultsKey = @"justinTime.checkIn";
static NSString * const kSleepCheckoutEndKey = @"justinTime.sleepCheckoutEnd";
static NSString * const kLastCheckoutKey = @"justinTime.lastCheckout";
static const NSTimeInterval kStillWorkingInterval = 30 * 60;
static const NSTimeInterval kCheckInSyncInterval = 15;
static const NSTimeInterval kMergeWindowSeconds = 15 * 60;

@interface MenuBarController : NSObject <NSApplicationDelegate, NSMenuDelegate, NSWindowDelegate>
@property (nonatomic, strong) NSStatusItem *statusItem;
@property (nonatomic, strong) NSMenu *menu;
@property (nonatomic, strong) NSTimer *stillWorkingTimer;
@property (nonatomic, strong) NSTimer *checkInSyncTimer;
@property (nonatomic, strong) NSSound *promptSound;
@property (nonatomic, strong) NSPanel *stillWorkingPanel;
@property (nonatomic, copy) NSArray<NSDictionary *> *cachedIssues;
@property (nonatomic, copy) NSString *lastError;
@property (nonatomic, assign) BOOL isRefreshing;
@property (nonatomic, assign) BOOL isCheckingOut;
@property (nonatomic, assign) BOOL stillWorkingPromptHandled;
@end

@implementation MenuBarController

- (void)start {
    self.cachedIssues = @[];
    self.statusItem = [[NSStatusBar systemStatusBar] statusItemWithLength:NSSquareStatusItemLength];
    self.statusItem.button.imagePosition = NSImageOnly;
    self.menu = [[NSMenu alloc] init];
    self.menu.delegate = self;
    self.statusItem.menu = self.menu;
    [self applyIdleAppearance];
    [self observeWorkspaceSleep];
    [self restoreCheckInState];
    [self finishPendingSleepCheckoutAttempt:0];
    [self refreshIssues];
}

- (void)dealloc {
    [[[NSWorkspace sharedWorkspace] notificationCenter] removeObserver:self];
}

- (void)observeWorkspaceSleep {
    NSNotificationCenter *center = [[NSWorkspace sharedWorkspace] notificationCenter];
    [center addObserver:self selector:@selector(workspaceWillSleep:) name:NSWorkspaceWillSleepNotification object:nil];
    [center addObserver:self selector:@selector(workspaceDidWake:) name:NSWorkspaceDidWakeNotification object:nil];
}

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    (void)notification;
    [self postCatchUpStillWorkingIfNeeded];
}

- (void)menuWillOpen:(NSMenu *)menu {
    [self rebuildMenu];
    [self refreshIssues];
    if ([self currentCheckIn]) {
        [self syncActiveCheckIn];
    }
}

- (NSURL *)apiBaseURL {
    NSString *raw = [[[NSProcessInfo processInfo] environment] objectForKey:@"JUSTIN_TIME_API_URL"];
    if (raw.length == 0) {
        raw = @"http://127.0.0.1:3000";
    }
    NSURL *url = [NSURL URLWithString:raw];
    if (url) return url;
    return [NSURL URLWithString:@"http://127.0.0.1:3000"];
}

- (NSString *)apiKey {
    NSString *key = [[[NSProcessInfo processInfo] environment] objectForKey:@"EXTENSION_API_KEY"];
    return key ?: @"";
}

- (NSDictionary *)currentCheckIn {
    NSDictionary *state = [[NSUserDefaults standardUserDefaults] dictionaryForKey:kCheckInDefaultsKey];
    if (![state isKindOfClass:[NSDictionary class]]) return nil;
    if (![state[@"issueKey"] isKindOfClass:[NSString class]]) return nil;
    return state;
}

- (void)saveCheckIn:(NSDictionary *)state {
    if (state) {
        [[NSUserDefaults standardUserDefaults] setObject:state forKey:kCheckInDefaultsKey];
        [self applyCheckedInAppearance:state];
        [self startStillWorkingTimer];
        [self startCheckInSyncTimer];
        return;
    }
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kCheckInDefaultsKey];
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kSleepCheckoutEndKey];
    [self applyIdleAppearance];
    [self stopStillWorkingTimer];
    [self stopCheckInSyncTimer];
}

- (void)restoreCheckInState {
    NSDictionary *state = [self currentCheckIn];
    if (!state) return;
    [self applyCheckedInAppearance:state];
    [self startStillWorkingTimer];
    [self startCheckInSyncTimer];
}

- (void)applyCheckedInAppearance:(NSDictionary *)state {
    self.statusItem.button.title = @"";
    self.statusItem.button.imagePosition = NSImageOnly;
    NSString *key = state[@"issueKey"];
    if ([key isKindOfClass:[NSString class]] && key.length > 0) {
        self.statusItem.button.toolTip = [NSString stringWithFormat:@"Checked in: %@", key];
    } else {
        self.statusItem.button.toolTip = @"Checked in";
    }
    [self applyActiveIcon];
}

- (void)applyIdleAppearance {
    self.statusItem.button.title = @"";
    self.statusItem.button.imagePosition = NSImageOnly;
    self.statusItem.button.toolTip = @"Justin Time";
    [self applyIdleIcon];
}

- (void)applyIdleIcon {
    NSImage *image = [NSImage imageWithSystemSymbolName:@"clock" accessibilityDescription:@"Justin Time"];
    image.template = YES;
    self.statusItem.button.image = image;
}

- (void)applyActiveIcon {
    NSImage *image = [NSImage imageWithSystemSymbolName:@"clock.fill" accessibilityDescription:@"Checked in"];
    image.template = YES;
    self.statusItem.button.image = image;
}

- (NSDate *)dateFromISO:(NSString *)iso {
    if (![iso isKindOfClass:[NSString class]] || iso.length == 0) return nil;
    return [[[NSISO8601DateFormatter alloc] init] dateFromString:iso];
}

- (NSDate *)pendingSleepCheckoutEnd {
    return [self dateFromISO:[[NSUserDefaults standardUserDefaults] stringForKey:kSleepCheckoutEndKey]];
}

- (void)rememberSleepCheckoutEnd:(NSDate *)endTime {
    [[NSUserDefaults standardUserDefaults] setObject:[self iso8601FromDate:endTime] forKey:kSleepCheckoutEndKey];
    [[NSUserDefaults standardUserDefaults] synchronize];
}

- (NSDate *)effectiveCheckoutEndTime {
    NSDate *sleepEnd = [self pendingSleepCheckoutEnd];
    if (sleepEnd) return sleepEnd;
    return [NSDate date];
}

- (void)workspaceWillSleep:(NSNotification *)notification {
    (void)notification;
    if (![self currentCheckIn]) return;
    if (![self pendingSleepCheckoutEnd]) {
        [self rememberSleepCheckoutEnd:[NSDate date]];
    }
    NSLog(@"Justin Time checking out for sleep");
    [self stopStillWorkingTimer];
    [self checkOutAt:[self effectiveCheckoutEndTime] then:nil];
}

- (void)workspaceDidWake:(NSNotification *)notification {
    (void)notification;
    [self finishPendingSleepCheckoutAttempt:0];
}

- (void)finishPendingSleepCheckoutAttempt:(NSInteger)attempt {
    NSDate *endTime = [self pendingSleepCheckoutEnd];
    if (!endTime) return;
    if (![self currentCheckIn]) {
        [[NSUserDefaults standardUserDefaults] removeObjectForKey:kSleepCheckoutEndKey];
        return;
    }
    if (self.isCheckingOut) {
        [self retrySleepCheckoutAfterDelay:attempt];
        return;
    }
    NSLog(@"Justin Time retrying sleep checkout (attempt %ld)", (long)attempt);
    [self checkOutAt:endTime then:^(BOOL success) {
        if (success) return;
        [self retrySleepCheckoutAfterDelay:attempt];
    }];
}

- (void)retrySleepCheckoutAfterDelay:(NSInteger)attempt {
    if (attempt >= 5) {
        NSLog(@"Justin Time sleep checkout gave up after retries");
        return;
    }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(2 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        [self finishPendingSleepCheckoutAttempt:attempt + 1];
    });
}

- (void)startStillWorkingTimer {
    [self.stillWorkingTimer invalidate];
    self.stillWorkingTimer = nil;
    if (![self currentCheckIn]) return;
    NSTimeInterval wait = [self secondsUntilNextPrompt];
    NSLog(@"Justin Time still-working timer in %.0fs", wait);
    NSTimer *timer = [NSTimer timerWithTimeInterval:wait
                                             target:self
                                           selector:@selector(stillWorkingTimerFired:)
                                           userInfo:nil
                                            repeats:NO];
    [[NSRunLoop mainRunLoop] addTimer:timer forMode:NSRunLoopCommonModes];
    self.stillWorkingTimer = timer;
}

- (void)stopStillWorkingTimer {
    [self.stillWorkingTimer invalidate];
    self.stillWorkingTimer = nil;
    [self dismissStillWorkingPrompt];
}

- (NSTimeInterval)secondsUntilNextPrompt {
    NSTimeInterval elapsed = [self elapsedCheckInSeconds];
    if (elapsed <= 0) return kStillWorkingInterval;
    NSTimeInterval wait = kStillWorkingInterval - fmod(elapsed, kStillWorkingInterval);
    if (wait < 1.0) return kStillWorkingInterval;
    return wait;
}

- (void)stillWorkingTimerFired:(NSTimer *)timer {
    (void)timer;
    if (![self currentCheckIn]) return;
    NSLog(@"Justin Time still-working timer fired");
    [self postStillWorkingNotification];
    [self startStillWorkingTimer];
}

- (NSTimeInterval)elapsedCheckInSeconds {
    NSDictionary *checkIn = [self currentCheckIn];
    NSString *iso = checkIn[@"startTime"];
    if (![iso isKindOfClass:[NSString class]]) return 0;
    NSDate *start = [[[NSISO8601DateFormatter alloc] init] dateFromString:iso];
    if (!start) return 0;
    return MAX([[NSDate date] timeIntervalSinceDate:start], 0);
}

- (void)postCatchUpStillWorkingIfNeeded {
    if ([self elapsedCheckInSeconds] < kStillWorkingInterval) return;
    NSLog(@"Justin Time posting catch-up still-working notification");
    [self postStillWorkingNotification];
}

- (NSString *)stillWorkingTitleForCheckIn:(NSDictionary *)checkIn {
    return [NSString stringWithFormat:@"Still working on %@?", checkIn[@"issueKey"] ?: @""];
}

- (NSString *)stillWorkingBodyForCheckIn:(NSDictionary *)checkIn {
    NSString *summary = checkIn[@"summary"] ?: @"";
    NSString *elapsed = [self formatElapsedSinceISO:checkIn[@"startTime"]];
    if (summary.length > 0) {
        return [NSString stringWithFormat:@"%@ · checked in %@", summary, elapsed];
    }
    return [NSString stringWithFormat:@"Checked in %@", elapsed];
}

- (NSRect)stillWorkingPanelFrame {
    NSRect screen = [[NSScreen mainScreen] visibleFrame];
    CGFloat width = 360;
    CGFloat height = 118;
    CGFloat margin = 12;
    return NSMakeRect(NSMaxX(screen) - width - margin, NSMaxY(screen) - height - margin, width, height);
}

- (void)addStillWorkingPromptControls:(NSView *)content title:(NSString *)title body:(NSString *)body {
    NSTextField *titleField = [NSTextField labelWithString:title];
    titleField.font = [NSFont boldSystemFontOfSize:13];
    titleField.frame = NSMakeRect(16, 78, 328, 20);
    [content addSubview:titleField];

    NSTextField *bodyField = [NSTextField wrappingLabelWithString:body];
    bodyField.font = [NSFont systemFontOfSize:12];
    bodyField.frame = NSMakeRect(16, 44, 328, 32);
    [content addSubview:bodyField];

    NSButton *noButton = [NSButton buttonWithTitle:@"No" target:self action:@selector(stillWorkingNoClicked)];
    noButton.frame = NSMakeRect(176, 10, 80, 28);
    [content addSubview:noButton];

    NSButton *yesButton = [NSButton buttonWithTitle:@"Yes" target:self action:@selector(stillWorkingYesClicked)];
    yesButton.keyEquivalent = @"\r";
    yesButton.frame = NSMakeRect(264, 10, 80, 28);
    [content addSubview:yesButton];
}

- (void)dismissStillWorkingPrompt {
    if (!self.stillWorkingPanel) return;
    self.stillWorkingPanel.delegate = nil;
    [self.stillWorkingPanel close];
    self.stillWorkingPanel = nil;
}

- (void)stillWorkingYesClicked {
    self.stillWorkingPromptHandled = YES;
    [self dismissStillWorkingPrompt];
}

- (void)stillWorkingNoClicked {
    [self checkoutFromStillWorkingPrompt];
}

- (void)checkoutFromStillWorkingPrompt {
    if (self.stillWorkingPromptHandled) return;
    self.stillWorkingPromptHandled = YES;
    [self dismissStillWorkingPrompt];
    [self stopStillWorkingTimer];
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kSleepCheckoutEndKey];
    [self checkOutAt:[NSDate date] then:nil];
}

- (void)windowWillClose:(NSNotification *)notification {
    if (notification.object != self.stillWorkingPanel) return;
    if (!self.stillWorkingPromptHandled) {
        [self checkoutFromStillWorkingPrompt];
    }
    self.stillWorkingPromptHandled = NO;
    self.stillWorkingPanel.delegate = nil;
    self.stillWorkingPanel = nil;
}

- (void)showStillWorkingPromptTitle:(NSString *)title body:(NSString *)body {
    self.stillWorkingPromptHandled = NO;
    [self dismissStillWorkingPrompt];
    NSPanel *panel = [[NSPanel alloc] initWithContentRect:[self stillWorkingPanelFrame]
                                                styleMask:(NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskNonactivatingPanel)
                                                  backing:NSBackingStoreBuffered
                                                    defer:NO];
    panel.level = NSFloatingWindowLevel;
    panel.hidesOnDeactivate = NO;
    panel.floatingPanel = YES;
    panel.becomesKeyOnlyIfNeeded = YES;
    panel.title = @"Justin Time";
    panel.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    panel.delegate = self;
    [self addStillWorkingPromptControls:panel.contentView title:title body:body];
    self.stillWorkingPanel = panel;
    [panel orderFrontRegardless];
}

- (void)playStillWorkingSound {
    [self.promptSound stop];
    NSSound *sound = [NSSound soundNamed:@"Glass"];
    if (!sound) {
        NSBeep();
        return;
    }
    self.promptSound = sound;
    [sound play];
}

- (void)postStillWorkingNotification {
    NSDictionary *checkIn = [self currentCheckIn];
    if (!checkIn) return;
    NSLog(@"Justin Time posting still-working prompt");
    [self playStillWorkingSound];
    [self showStillWorkingPromptTitle:[self stillWorkingTitleForCheckIn:checkIn]
                                 body:[self stillWorkingBodyForCheckIn:checkIn]];
}

- (void)refreshIssues {
    if (self.isRefreshing) return;
    self.isRefreshing = YES;

    NSURL *url = [[self apiBaseURL] URLByAppendingPathComponent:@"api/jira/in-progress"];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
    [request setValue:[self apiKey] forHTTPHeaderField:@"x-api-key"];
    request.timeoutInterval = 20;

    [[[NSURLSession sharedSession] dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            self.isRefreshing = NO;
            [self handleIssuesData:data response:response error:error];
        });
    }] resume];
}

- (void)handleIssuesData:(NSData *)data response:(NSURLResponse *)response error:(NSError *)error {
    if (error) {
        self.lastError = error.localizedDescription;
        [self rebuildMenu];
        return;
    }

    NSInteger status = 0;
    if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
        status = [(NSHTTPURLResponse *)response statusCode];
    }
    if (status == 401) {
        self.lastError = @"Unauthorized — check EXTENSION_API_KEY";
        [self rebuildMenu];
        return;
    }
    if (status < 200 || status >= 300) {
        self.lastError = [NSString stringWithFormat:@"HTTP %ld from justin-time", (long)status];
        [self rebuildMenu];
        return;
    }
    if (!data) {
        self.lastError = @"Empty response from justin-time";
        [self rebuildMenu];
        return;
    }

    id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    NSArray *rawIssues = nil;
    if ([json isKindOfClass:[NSDictionary class]]) {
        rawIssues = json[@"issues"];
    }
    if (![rawIssues isKindOfClass:[NSArray class]]) {
        self.lastError = @"Could not parse ticket list";
        [self rebuildMenu];
        return;
    }

    NSMutableArray *issues = [NSMutableArray array];
    for (id item in rawIssues) {
        if (![item isKindOfClass:[NSDictionary class]]) continue;
        NSString *key = item[@"key"];
        if (![key isKindOfClass:[NSString class]] || key.length == 0) continue;
        NSString *summary = item[@"summary"];
        if (![summary isKindOfClass:[NSString class]]) summary = @"";
        [issues addObject:@{ @"key": key, @"summary": summary }];
    }
    self.cachedIssues = issues;
    self.lastError = nil;
    [self rebuildMenu];
}

- (void)rebuildMenu {
    [self.menu removeAllItems];
    NSDictionary *checkIn = [self currentCheckIn];
    if (checkIn) {
        [self addCheckedInSection:checkIn];
    }
    [self addTicketSection];
    [self.menu addItem:[NSMenuItem separatorItem]];
    [self addItemWithTitle:@"Open Justin Time" action:@selector(openDashboard)];
}

- (void)addCheckedInSection:(NSDictionary *)checkIn {
    NSString *elapsed = [self formatElapsedSinceISO:checkIn[@"startTime"]];
    NSString *headerTitle = [NSString stringWithFormat:@"Checked in: %@  (%@)", checkIn[@"issueKey"], elapsed];
    NSMenuItem *header = [[NSMenuItem alloc] initWithTitle:headerTitle action:nil keyEquivalent:@""];
    header.enabled = NO;
    [self.menu addItem:header];
    [self addItemWithTitle:@"Check Out" action:@selector(checkOutClicked)];
    [self.menu addItem:[NSMenuItem separatorItem]];
}

- (void)addTicketSection {
    NSMenuItem *heading = [[NSMenuItem alloc] initWithTitle:@"In Progress (newest first)" action:nil keyEquivalent:@""];
    heading.enabled = NO;
    [self.menu addItem:heading];

    if (self.lastError.length > 0) {
        NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:self.lastError action:nil keyEquivalent:@""];
        item.enabled = NO;
        [self.menu addItem:item];
    }

    if (self.cachedIssues.count == 0 && self.lastError.length == 0) {
        NSString *label = self.isRefreshing ? @"Loading tickets…" : @"No in-progress tickets";
        NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:label action:nil keyEquivalent:@""];
        item.enabled = NO;
        [self.menu addItem:item];
        return;
    }

    NSString *activeKey = [self currentCheckIn][@"issueKey"];
    for (NSDictionary *issue in self.cachedIssues) {
        NSString *title = [self truncated:[NSString stringWithFormat:@"%@  %@", issue[@"key"], issue[@"summary"]] limit:80];
        NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:title action:@selector(ticketClicked:) keyEquivalent:@""];
        item.target = self;
        item.representedObject = issue;
        if ([issue[@"key"] isEqualToString:activeKey]) {
            item.state = NSControlStateValueOn;
        }
        [self.menu addItem:item];
    }
}

- (void)addItemWithTitle:(NSString *)title action:(SEL)action {
    NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:title action:action keyEquivalent:@""];
    item.target = self;
    [self.menu addItem:item];
}

- (void)ticketClicked:(NSMenuItem *)sender {
    NSDictionary *issue = sender.representedObject;
    if (![issue isKindOfClass:[NSDictionary class]]) return;
    NSString *key = issue[@"key"];
    NSString *activeKey = [self currentCheckIn][@"issueKey"];
    if ([key isEqualToString:activeKey]) return;

    if ([self currentCheckIn]) {
        [self checkOutThen:^(BOOL success) {
            if (success) {
                [self beginCheckIn:issue];
            }
        }];
        return;
    }
    [self beginCheckIn:issue];
}

- (void)checkOutClicked {
    [self checkOutThen:nil];
}

- (NSDictionary *)lastCheckout {
    NSDictionary *state = [[NSUserDefaults standardUserDefaults] dictionaryForKey:kLastCheckoutKey];
    if (![state isKindOfClass:[NSDictionary class]]) return nil;
    if (![state[@"issueKey"] isKindOfClass:[NSString class]]) return nil;
    return state;
}

- (void)rememberLastCheckoutForIssueKey:(NSString *)key
                       originalStartTime:(NSString *)startTime
                            checkoutTime:(NSDate *)endTime {
    if (![key isKindOfClass:[NSString class]] || key.length == 0) return;
    if (![startTime isKindOfClass:[NSString class]] || startTime.length == 0) return;
    NSDictionary *record = @{
        @"issueKey": key,
        @"originalStartTime": startTime,
        @"checkoutTime": [self iso8601FromDate:endTime ?: [NSDate date]],
    };
    [[NSUserDefaults standardUserDefaults] setObject:record forKey:kLastCheckoutKey];
    [[NSUserDefaults standardUserDefaults] synchronize];
}

- (void)clearLastCheckout {
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kLastCheckoutKey];
}

- (NSString *)mergedStartTimeForIssue:(NSDictionary *)issue shouldUndoLast:(BOOL *)shouldUndoLast {
    NSString *key = issue[@"key"];
    NSString *startTime = [self iso8601FromDate:[NSDate date]];
    if (shouldUndoLast) *shouldUndoLast = NO;

    NSDictionary *last = [self lastCheckout];
    if (![last[@"issueKey"] isEqualToString:key]) {
        [self clearLastCheckout];
        return startTime;
    }

    NSDate *checkoutTime = [self dateFromISO:last[@"checkoutTime"]];
    if (!checkoutTime) {
        [self clearLastCheckout];
        return startTime;
    }

    NSTimeInterval gap = [[NSDate date] timeIntervalSinceDate:checkoutTime];
    if (gap < 0 || gap > kMergeWindowSeconds) {
        [self clearLastCheckout];
        return startTime;
    }

    NSString *mergedStart = last[@"originalStartTime"];
    if (![mergedStart isKindOfClass:[NSString class]] || mergedStart.length == 0) {
        [self clearLastCheckout];
        return startTime;
    }

    if (shouldUndoLast) *shouldUndoLast = YES;
    return mergedStart;
}

- (void)beginCheckIn:(NSDictionary *)issue {
    BOOL shouldUndoLast = NO;
    NSString *key = issue[@"key"] ?: @"";
    NSString *startTime = [self mergedStartTimeForIssue:issue shouldUndoLast:&shouldUndoLast];
    NSDictionary *state = @{
        @"issueKey": key,
        @"summary": issue[@"summary"] ?: @"",
        @"startTime": startTime,
    };

    if (!shouldUndoLast) {
        [self saveCheckIn:state];
        [self rebuildMenu];
        return;
    }

    NSString *meetingId = [NSString stringWithFormat:@"checkin-%@", key];
    [self postUndoLastSessionForMeetingId:meetingId completion:^(BOOL success) {
        if (!success) {
            NSLog(@"Justin Time merge undo failed; starting fresh check-in");
            NSMutableDictionary *freshState = [state mutableCopy];
            freshState[@"startTime"] = [self iso8601FromDate:[NSDate date]];
            [self clearLastCheckout];
            [self saveCheckIn:freshState];
        } else {
            [self clearLastCheckout];
            [self saveCheckIn:state];
        }
        [self rebuildMenu];
    }];
}

- (void)checkOutThen:(void (^)(BOOL success))completion {
    [self checkOutAt:[self effectiveCheckoutEndTime] then:completion];
}

- (void)checkOutAt:(NSDate *)endTime then:(void (^)(BOOL success))completion {
    NSDictionary *checkIn = [self currentCheckIn];
    if (!checkIn) {
        if (completion) completion(YES);
        return;
    }
    if (self.isCheckingOut) {
        if (completion) completion(NO);
        return;
    }

    NSString *key = checkIn[@"issueKey"];
    NSString *summary = checkIn[@"summary"] ?: @"";
    NSString *title = summary.length == 0 ? key : [NSString stringWithFormat:@"%@: %@", key, summary];
    NSDictionary *payload = @{
        @"meetingId": [NSString stringWithFormat:@"checkin-%@", key],
        @"startTime": checkIn[@"startTime"] ?: [self iso8601FromDate:[NSDate date]],
        @"endTime": [self iso8601FromDate:endTime ?: [NSDate date]],
        @"attendees": @[],
        @"jiraIssueId": key,
        @"title": title,
        @"source": @"menubar",
    };

    self.isCheckingOut = YES;
    [self postJSONPath:@"api/track" payload:payload completion:^(BOOL success, NSString *errorMessage) {
        self.isCheckingOut = NO;
        if (!success) {
            self.lastError = errorMessage ?: @"Check-out failed";
            [self rebuildMenu];
            if (completion) completion(NO);
            return;
        }
        [self rememberLastCheckoutForIssueKey:key
                            originalStartTime:checkIn[@"startTime"] ?: payload[@"startTime"]
                                 checkoutTime:endTime ?: [NSDate date]];
        [self saveCheckIn:nil];
        self.lastError = nil;
        [self rebuildMenu];
        if (completion) completion(YES);
    }];
}

- (void)postUndoLastSessionForMeetingId:(NSString *)meetingId
                             completion:(void (^)(BOOL success))completion {
    NSDictionary *payload = @{ @"meetingId": meetingId ?: @"" };
    [self postJSONPath:@"api/track/undo-last-session" payload:payload completion:^(BOOL success, NSString *errorMessage) {
        if (!success) {
            NSLog(@"Justin Time failed to undo last session: %@", errorMessage);
        }
        if (completion) completion(success);
    }];
}

- (void)startCheckInSyncTimer {
    [self.checkInSyncTimer invalidate];
    self.checkInSyncTimer = nil;
    if (![self currentCheckIn]) return;
    [self syncActiveCheckIn];
    NSTimer *timer = [NSTimer timerWithTimeInterval:kCheckInSyncInterval
                                             target:self
                                           selector:@selector(checkInSyncTimerFired:)
                                           userInfo:nil
                                            repeats:YES];
    [[NSRunLoop mainRunLoop] addTimer:timer forMode:NSRunLoopCommonModes];
    self.checkInSyncTimer = timer;
}

- (void)stopCheckInSyncTimer {
    [self.checkInSyncTimer invalidate];
    self.checkInSyncTimer = nil;
}

- (void)checkInSyncTimerFired:(NSTimer *)timer {
    (void)timer;
    [self syncActiveCheckIn];
}

- (void)syncActiveCheckIn {
    NSDictionary *checkIn = [self currentCheckIn];
    if (!checkIn) return;
    NSDictionary *payload = @{
        @"issueKey": checkIn[@"issueKey"] ?: @"",
        @"summary": checkIn[@"summary"] ?: @"",
        @"startTime": checkIn[@"startTime"] ?: [self iso8601FromDate:[NSDate date]],
    };
    [self postJSONPath:@"api/check-in" payload:payload completion:^(BOOL success, NSString *errorMessage) {
        if (success) return;
        NSLog(@"Justin Time failed to sync check-in: %@", errorMessage);
    }];
}

- (void)postJSONPath:(NSString *)path payload:(NSDictionary *)payload completion:(void (^)(BOOL success, NSString *errorMessage))completion {
    NSURL *url = [[self apiBaseURL] URLByAppendingPathComponent:path];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
    request.HTTPMethod = @"POST";
    [request setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    [request setValue:[self apiKey] forHTTPHeaderField:@"x-api-key"];
    request.timeoutInterval = 20;
    request.HTTPBody = [NSJSONSerialization dataWithJSONObject:payload options:0 error:nil];

    [[[NSURLSession sharedSession] dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (error) {
                completion(NO, error.localizedDescription);
                return;
            }
            NSInteger status = 0;
            if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
                status = [(NSHTTPURLResponse *)response statusCode];
            }
            if (status < 200 || status >= 300) {
                NSString *body = data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : @"";
                completion(NO, [NSString stringWithFormat:@"HTTP %ld %@", (long)status, body]);
                return;
            }
            completion(YES, nil);
        });
    }] resume];
}

- (void)openDashboard {
    [[NSWorkspace sharedWorkspace] openURL:[self apiBaseURL]];
}

- (NSString *)iso8601FromDate:(NSDate *)date {
    NSISO8601DateFormatter *formatter = [[NSISO8601DateFormatter alloc] init];
    return [formatter stringFromDate:date];
}

- (NSString *)formatElapsedSinceISO:(NSString *)iso {
    if (![iso isKindOfClass:[NSString class]] || iso.length == 0) return @"0m";
    NSDate *start = [[[NSISO8601DateFormatter alloc] init] dateFromString:iso];
    if (!start) return @"0m";
    NSInteger seconds = (NSInteger)MAX([[NSDate date] timeIntervalSinceDate:start], 0);
    NSInteger hours = seconds / 3600;
    NSInteger minutes = (seconds % 3600) / 60;
    if (hours > 0) {
        return [NSString stringWithFormat:@"%ldh %ldm", (long)hours, (long)minutes];
    }
    return [NSString stringWithFormat:@"%ldm", (long)minutes];
}

- (NSString *)truncated:(NSString *)text limit:(NSInteger)limit {
    if ((NSInteger)text.length <= limit) return text;
    return [[text substringToIndex:(NSUInteger)(limit - 1)] stringByAppendingString:@"…"];
}

@end

int main(int argc, const char * argv[]) {
    (void)argc;
    (void)argv;
    static MenuBarController *controller;
    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
        controller = [MenuBarController new];
        app.delegate = controller;
        [controller start];
        [app run];
    }
    return 0;
}
