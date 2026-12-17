// Compile with clang -fobjc-arc -framework Foundation -framework AVFoundation
// and pass a temporary .wav path. No hardware output or real lesson data.
#define MILAH_OFFLINE_RENDER
#import "../src-tauri/src/reader_audio.m"
#import <assert.h>

int main(int argc, char **argv) {
    @autoreleasepool {
        assert(argc == 2);
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]]];
        assert(![NSFileManager.defaultManager fileExistsAtPath:url.path]);
        AVAudioFormat *format = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:48000 channels:1];
        AVAudioPCMBuffer *source = [[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:144000];
        source.frameLength = source.frameCapacity;
        for (int i = 0; i < 144000; ++i) source.floatChannelData[0][i] = (1 + i % 997) / 1024.f;
        AVAudioFile *out = [[AVAudioFile alloc] initForWriting:url settings:format.settings error:nil];
        assert([out writeFromBuffer:source error:nil]);
        out = nil;
        assert(milah_reader_audio(argv[1], 0, 0) == 3);
        AVAudioPCMBuffer *block = [[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:16384];
        // Eight play intervals observed at 11.83–15.03 in the screen recording.
        int milliseconds[] = {184,167,150,183,166,217,117,183};
        int frame = 0;
        for (int i = 0; i < 8; ++i) {
            assert(milah_reader_audio(NULL, 1, 0) >= 0);
            int count = milliseconds[i] * 48;
            assert([engine renderOffline:count toBuffer:block error:nil] == AVAudioEngineManualRenderingStatusSuccess);
            for (int j = 0; j < count; ++j) {
                assert(fabs(block.floatChannelData[0][j] - source.floatChannelData[0][frame++]) < 1e-5);
            }
            double paused = milah_reader_audio(NULL, 2, 0);
            assert([engine renderOffline:8192 toBuffer:block error:nil] == AVAudioEngineManualRenderingStatusSuccess);
            assert(fabs(paused - frame / 48000.) < 1e-6);
            for (int j = 0; j < 8192; ++j) assert(block.floatChannelData[0][j] == 0);
            assert(paused == milah_reader_audio(NULL, 6, 0));
        }
        printf("8 bursts, %d continuous samples, 8 silent pauses\n", frame);
        assert(milah_reader_audio(NULL, 3, 2) == 2);
        milah_reader_audio(NULL, 1, 0);
        assert([engine renderOffline:1024 toBuffer:block error:nil] == AVAudioEngineManualRenderingStatusSuccess);
        assert(fabs(block.floatChannelData[0][0] - source.floatChannelData[0][96000]) < 1e-5);
        assert(milah_reader_audio(NULL, 4, 0.75) >= 2 && pitch.rate == 0.75);
        assert(milah_reader_audio(NULL, 4, 1) >= 2 && !pitch);
        milah_reader_audio(NULL, 5, 0);
    }
}
