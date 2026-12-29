package com.asher.baozhang;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/**
 * Page ranges for a PDF that holds several receipts. Each receipt refers to its pages in the one
 * stored file, so the original is neither re-encoded nor duplicated.
 */
final class PdfSplit {
    static final class Part {
        /** Zero-based first page and number of pages. */
        final int first,pages;
        Part(int first,int pages){this.first=first;this.pages=pages;}
    }
    /** sizes lists how many consecutive pages each receipt takes; together they must cover the whole PDF. */
    static List<Part> parts(int pageCount,int[] sizes){
        List<Part> out=new ArrayList<>();int first=0;
        for(int size:sizes){
            if(size<1||size>pageCount-first)throw new IllegalArgumentException("PDF 拆分方式无效");
            out.add(new Part(first,size));first+=size;
        }
        if(out.isEmpty()||first!=pageCount)throw new IllegalArgumentException("PDF 拆分方式无效");
        return out;
    }
    /** Identifies the same pages of the same file, so importing them again is still reported as a duplicate. */
    static String hash(String fileHash,Part part) throws Exception {
        byte[] digest=MessageDigest.getInstance("SHA-256").digest((fileHash+"#"+part.first+"+"+part.pages).getBytes(StandardCharsets.UTF_8));
        StringBuilder out=new StringBuilder();for(byte b:digest)out.append(String.format("%02x",b&255));
        return out.toString();
    }
}
