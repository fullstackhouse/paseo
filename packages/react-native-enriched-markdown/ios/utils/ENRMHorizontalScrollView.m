#import "ENRMHorizontalScrollView.h"

#if !TARGET_OS_OSX
#import <React/RCTSurfaceTouchHandler.h>
#endif

@implementation ENRMHorizontalScrollView

#if !TARGET_OS_OSX
- (instancetype)initWithFrame:(CGRect)frame
{
  if (self = [super initWithFrame:frame]) {
    [self.panGestureRecognizer addTarget:self action:@selector(enrm_handlePan:)];
  }
  return self;
}

- (void)enrm_handlePan:(UIPanGestureRecognizer *)recognizer
{
  if (recognizer.state != UIGestureRecognizerStateBegan) {
    return;
  }
  for (UIView *view = self.superview; view != nil; view = view.superview) {
    for (UIGestureRecognizer *candidate in view.gestureRecognizers) {
      if ([candidate isKindOfClass:[RCTSurfaceTouchHandler class]]) {
        // Disabling a recognizer cancels its touches, which React Native reports to JS.
        candidate.enabled = NO;
        candidate.enabled = YES;
        return;
      }
    }
  }
}
#endif

@end
