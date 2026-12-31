package com.swmansion.enriched.markdown.renderer

import android.text.SpannableStringBuilder
import android.util.SizeF
import com.facebook.react.uimanager.PixelUtil
import com.swmansion.enriched.markdown.parser.MarkdownASTNode
import com.swmansion.enriched.markdown.utils.text.extensions.isInlineImage
import com.swmansion.enriched.markdown.utils.text.span.SPAN_FLAGS_EXCLUSIVE_EXCLUSIVE

class ImageRenderer : NodeRenderer {
  override fun render(
    node: MarkdownASTNode,
    builder: SpannableStringBuilder,
    onLinkPress: ((String, String) -> Unit)?,
    onLinkLongPress: ((String) -> Unit)?,
    factory: RendererFactory,
  ) {
    val imageUrl = node.getAttribute("url") ?: return

    val isInline = builder.isInlineImage()
    val start = builder.length

    // Append Object Replacement Character as the span anchor
    builder.append("\uFFFC")
    val end = builder.length

    val altText = extractTextFromNode(node)

    val span =
      factory.createImageSpan(
        imageUrl = imageUrl,
        isInline = isInline,
        altText = altText,
        displaySize = displaySizePx(node),
      )

    builder.setSpan(
      span,
      start,
      end,
      SPAN_FLAGS_EXCLUSIVE_EXCLUSIVE,
    )

    // Notify factory for external span tracking/collection
    factory.registerImageSpan(span)
  }

  private fun displaySizePx(node: MarkdownASTNode): SizeF? {
    val width = node.getAttribute("width")?.toFloatOrNull() ?: return null
    val height = node.getAttribute("height")?.toFloatOrNull() ?: return null
    if (width <= 0f || height <= 0f) return null
    return SizeF(PixelUtil.toPixelFromDIP(width), PixelUtil.toPixelFromDIP(height))
  }

  /**
   * Recursively extracts text content from children to use as alt text.
   */
  private fun extractTextFromNode(node: MarkdownASTNode): String {
    val buffer = StringBuilder()
    appendChildText(node, buffer)
    return buffer.toString().trim()
  }

  private fun appendChildText(
    node: MarkdownASTNode,
    buffer: StringBuilder,
  ) {
    node.content.let { buffer.append(it) }
    node.children.forEach { child -> appendChildText(child, buffer) }
  }
}
