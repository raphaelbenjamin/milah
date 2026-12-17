#import <AVFoundation/AVFoundation.h>

// Calls are serialized by the Rust transport. Keep the output graph and scheduled
// file alive across pauses. Only seeks and changes of speed reset the node's sample timeline.
static AVAudioEngine *engine;
static AVAudioPlayerNode *player;
static AVAudioUnitTimePitch *pitch;
static AVAudioFile *file;
static AVAudioFramePosition base, position;
static BOOL playing;

#ifndef MILAH_OFFLINE_RENDER
#import <MediaPlayer/MediaPlayer.h>

extern bool milah_remote_command(uint32_t channel, uint8_t action);
static uint32_t remoteChannel;
static NSString *lessonTitle;
static BOOL published;

// Serialized with the engine. All MediaPlayer objects stay on the main queue.
void milah_set_remote(uint32_t channel, const char *title) {
    remoteChannel = channel;
    lessonTitle = [NSString stringWithUTF8String:title];
}

static void publishPlayback(BOOL clear) {
    if (!published && (clear || !playing)) return;
    published = !clear;
    uint32_t channel = remoteChannel;
    NSString *title = lessonTitle;
    double rate = playing ? (pitch ? pitch.rate : 1) : 0;
    double hz = file.processingFormat.sampleRate;
    double elapsed = clear ? 0 : position / hz;
    double duration = clear ? 0 : file.length / hz;
    dispatch_async(dispatch_get_main_queue(), ^{
        static NSArray *handlers;
        MPRemoteCommandCenter *center = MPRemoteCommandCenter.sharedCommandCenter;
        MPNowPlayingInfoCenter *info = MPNowPlayingInfoCenter.defaultCenter;
        NSArray<MPRemoteCommand *> *commands = @[center.togglePlayPauseCommand, center.playCommand, center.pauseCommand];
        if (clear) {
            for (NSUInteger i = 0; i < handlers.count; i++) {
                [commands[i] removeTarget:handlers[i]];
                commands[i].enabled = NO;
            }
            handlers = nil;
            info.playbackState = MPNowPlayingPlaybackStateStopped;
            info.nowPlayingInfo = nil;
            return;
        }
        if (!handlers) {
            NSMutableArray *targets = [NSMutableArray array];
            for (NSUInteger i = 0; i < commands.count; i++) {
                commands[i].enabled = YES;
                [targets addObject:[commands[i] addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
                    return milah_remote_command(channel, (uint8_t)i)
                        ? MPRemoteCommandHandlerStatusSuccess : MPRemoteCommandHandlerStatusNoSuchContent;
                }]];
            }
            handlers = targets;
        }
        info.nowPlayingInfo = @{MPMediaItemPropertyTitle: title.length ? title : @"Milah",
                                MPMediaItemPropertyPlaybackDuration: @(duration),
                                MPNowPlayingInfoPropertyElapsedPlaybackTime: @(elapsed),
                                MPNowPlayingInfoPropertyPlaybackRate: @(rate)};
        info.playbackState = rate > 0 ? MPNowPlayingPlaybackStatePlaying : MPNowPlayingPlaybackStatePaused;
    });
}
#else
static void publishPlayback(BOOL clear) {}
#endif

static void closeReader(void) {
    publishPlayback(YES);
    [player stop];
    [engine stop];
    engine = nil;
    player = nil;
    file = nil;
    pitch = nil;
    playing = NO;
}

static void schedule(AVAudioFramePosition frame) {
    [player stop];
    base = position = frame;
    if (frame < file.length) {
        [player scheduleSegment:file startingFrame:frame frameCount:(AVAudioFrameCount)(file.length-frame)
                         atTime:nil completionHandler:nil];
        [player prepareWithFrameCount:4096];
    }
}

// A bypassed time-pitch unit still reads ahead. Keep it entirely out of
// the normal-speed graph so pause boundaries land on the rendered sample.
static BOOL configure(double rate, AVAudioFramePosition start) {
    [player stop];
    [engine stop];
    engine = [AVAudioEngine new];
    player = [AVAudioPlayerNode new];
    [engine attachNode:player];
    pitch = nil;
    if (rate == 1) {
        [engine connect:player to:engine.mainMixerNode format:file.processingFormat];
    } else {
        pitch = [AVAudioUnitTimePitch new];
        pitch.rate = rate;
        [engine attachNode:pitch];
        [engine connect:player to:pitch format:file.processingFormat];
        [engine connect:pitch to:engine.mainMixerNode format:file.processingFormat];
    }
#ifdef MILAH_OFFLINE_RENDER
    if (![engine enableManualRenderingMode:AVAudioEngineManualRenderingModeOffline
                                    format:file.processingFormat maximumFrameCount:16384 error:nil]) return NO;
#endif
    [engine prepare];
    schedule(start);
    return [engine startAndReturnError:nil];
}

static BOOL openReader(const char *path) {
    closeReader();
    NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
    file = [[AVAudioFile alloc] initForReading:url error:nil];
    if (!file || file.length <= 0 || file.length > UINT32_MAX) return NO;
    return configure(1, 0);
}

static void samplePosition(void) {
    AVAudioTime *render = player.lastRenderTime;
    AVAudioTime *time = render.sampleTimeValid ? [player playerTimeForNodeTime:render] : nil;
    if (time.sampleTimeValid)
        position = MIN(file.length, MAX(position, base + time.sampleTime));
}

double milah_reader_audio(const char *path, int action, double value) {
    @autoreleasepool {
        @try {
            if (action == 0) {
                if (openReader(path)) return file.length / file.processingFormat.sampleRate;
                closeReader();
                return -1;
            }
            if (action == 5) { closeReader(); return 0; }
            if (!engine) return -1;
            double hz = file.processingFormat.sampleRate;
            if (action == 1) {
                if (!engine.running && ![engine startAndReturnError:nil]) { closeReader(); return -1; }
                if (position >= file.length) schedule(0);
                if (!playing) [player play];
                playing = YES;
            } else if (action == 2 && playing) {
                samplePosition();
                [player pause];
                playing = NO;
            } else if (action == 3) {
                schedule(llround(fmin(file.length, fmax(0, value * hz))));
                if (playing && position < file.length) [player play];
            } else if (action == 4) {
                if (playing) samplePosition();
                if (!configure(value, position)) { closeReader(); return -1; }
                if (playing && position < file.length) [player play];
            }
            if (playing) {
                if (!engine.running) { closeReader(); return -1; }
                samplePosition();
                if (position >= file.length) { [player pause]; playing = NO; }
            }
            if (action != 6 || !playing) publishPlayback(NO);
            return position / hz;
        } @catch (NSException *exception) {
            NSLog(@"Reader audio: %@", exception.reason);
            closeReader();
            return -1;
        }
    }
}
