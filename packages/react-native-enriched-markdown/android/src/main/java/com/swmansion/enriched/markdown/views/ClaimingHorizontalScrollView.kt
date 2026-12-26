package com.swmansion.enriched.markdown.views

import android.content.Context
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.widget.HorizontalScrollView
import com.facebook.react.uimanager.events.NativeGestureUtil
import kotlin.math.abs

/**
 * Claims overflowing blocks before ancestor gesture handlers can activate, and cancels the touch in
 * JS once the block scrolls, as React Native's own ScrollView does. JS responders see touches
 * whatever the native views claim, so without the cancel a swipeable parent moves along.
 */
internal class ClaimingHorizontalScrollView(context: Context) : HorizontalScrollView(context) {
  private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
  private var downX = 0f
  private var downY = 0f
  private var claimed = false
  private var jsTouchCancelled = false

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (event.actionMasked == MotionEvent.ACTION_DOWN) {
      downX = event.x
      downY = event.y
      claimed = canScrollHorizontally(-1) || canScrollHorizontally(1)
      if (claimed) parent.requestDisallowInterceptTouchEvent(true)
    }

    val handled = super.dispatchTouchEvent(event)
    when (event.actionMasked) {
      MotionEvent.ACTION_MOVE -> {
        if (claimed) {
          val dx = abs(event.x - downX)
          val dy = abs(event.y - downY)
          if (dy > dx && dy > touchSlop) {
            // Release after native dispatch, which can itself disallow interception.
            parent.requestDisallowInterceptTouchEvent(false)
            claimed = false
          } else if (dx > touchSlop && !jsTouchCancelled) {
            jsTouchCancelled = true
            NativeGestureUtil.notifyNativeGestureStarted(this, event)
          }
        }
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        claimed = false
        if (jsTouchCancelled) {
          jsTouchCancelled = false
          NativeGestureUtil.notifyNativeGestureEnded(this, event)
        }
      }
    }
    return handled
  }
}
