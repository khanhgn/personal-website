import { defineDocumentType, makeSource } from 'contentlayer/source-files'
import rehypeAutolinkHeadings from 'rehype-autolink-headings'
import rehypePrettyCode from 'rehype-pretty-code'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'

const Post = defineDocumentType(() => ({
  name: 'Post',
  filePathPattern: `**/*.mdx`,
  contentType: 'mdx',
  fields: {
    title: {
      type: 'string',
      description: 'The title of the post',
      required: true,
    },
    date: {
      type: 'date',
      description: 'The date of the post',
      required: true,
    },
    description: {
      type: 'string',
      description: 'The description of the post',
      required: true,
    },
    image: {
      type: 'string',
      description: 'Lead image, shown beside the title and as the list thumbnail',
      required: false,
    },
    thumbnail: {
      type: 'string',
      description: 'Optional list thumbnail; defaults to the lead image',
      required: false,
    },
    imageLayout: {
      type: 'string',
      description: "'wide' for a 1200x630 lead image shown full width under the title, 'full' for a 5:4 painting",
      required: false,
    },
    cardCrop: {
      type: 'string',
      description: "'top' keeps the top of a tall image on the share card; the default crops from the centre",
      required: false,
    },
    imageCaption: {
      type: 'string',
      description: 'Caption shown under the lead image',
      required: false,
    },
    imageCredit: {
      type: 'string',
      description: 'Link to the lead image source, shown after the caption',
      required: false,
    },
    imageSource: {
      type: 'string',
      description: 'Where the lead image came from, shown as a credit',
      required: false,
    },
  },
  computedFields: {
    url: {
      type: 'string',
      resolve: (doc) => `/posts/${doc._raw.flattenedPath}`,
    },
  },
}))

export default makeSource({
  contentDirPath: 'posts',
  documentTypes: [Post],
  mdx: {
    remarkPlugins: [remarkGfm],
    rehypePlugins: [
      rehypeSlug,
      [
        rehypePrettyCode,
        {
          theme: 'one-dark-pro',
          onVisitLine(node) {
            // Prevent lines from collapsing in `display: grid` mode, and allow empty
            // lines to be copy/pasted
            if (node.children.length === 0) {
              node.children = [{ type: 'text', value: ' ' }]
            }
          },
          onVisitHighlightedLine(node) {
            node.properties.className.push('line--highlighted')
          },
          onVisitHighlightedWord(node) {
            node.properties.className = ['word--highlighted']
          },
        },
      ],
      [
        rehypeAutolinkHeadings,
        {
          properties: {
            className: ['anchor'],
          },
        },
      ],
    ],
  },
})
