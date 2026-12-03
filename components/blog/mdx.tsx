import Link from "next/link";
import Image from "next/image";
import { compileMDX } from "next-mdx-remote/rsc";
import remarkGfm from "remark-gfm";
import rehypeSlug from "rehype-slug";
import rehypePrettyCode, { type Options } from "rehype-pretty-code";
import type { ComponentProps, ReactNode } from "react";

const prettyCodeOptions: Options = {
  theme: { light: "github-light", dark: "github-dark" },
  // With two themes the plugin emits --shiki-light / --shiki-dark CSS
  // variables per token; blog.css picks one via the .dark class.
  keepBackground: false,
};

const components = {
  a: ({ href = "", children, ...rest }: ComponentProps<"a">) => {
    if (href.startsWith("/") || href.startsWith("#")) {
      return (
        <Link href={href} {...rest}>
          {children}
        </Link>
      );
    }
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" {...rest}>
        {children}
      </a>
    );
  },
  // Markdown images carry no dimensions, so fall back to a lazy native <img>.
  // Use <Figure> in MDX when width/height are known (optimised via next/image).
  img: ({ alt = "", src, ...rest }: ComponentProps<"img">) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} src={typeof src === "string" ? src : undefined} loading="lazy" decoding="async" {...rest} />
  ),
  table: (props: ComponentProps<"table">) => (
    <div className="blog-table-wrap" tabIndex={0} role="region" aria-label="table">
      <table {...props} />
    </div>
  ),
  Figure: ({
    src,
    alt,
    width,
    height,
    caption,
  }: {
    src: string;
    alt: string;
    width: number;
    height: number;
    caption?: ReactNode;
  }) => (
    <figure>
      <Image
        src={src}
        alt={alt}
        width={width}
        height={height}
        sizes="(min-width: 1024px) 68ch, 100vw"
        loading="lazy"
      />
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  ),
};

/** Compiles trusted, repository-owned MDX on the server. Ships no client JS. */
export async function MdxContent({ source }: { source: string }) {
  const { content } = await compileMDX({
    source,
    components,
    options: {
      mdxOptions: {
        remarkPlugins: [remarkGfm],
        rehypePlugins: [rehypeSlug, [rehypePrettyCode, prettyCodeOptions]],
      },
    },
  });
  return <div className="blog-prose">{content}</div>;
}
