package com.asher.baozhang;

import org.junit.Test;
import static org.junit.Assert.*;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

public class PdfSplitTest {
    @Test public void everyPageBecomesItsOwnReceiptInOrder() {
        List<PdfSplit.Part> parts=PdfSplit.parts(3,new int[]{1,1,1});
        assertEquals(3,parts.size());
        for(int i=0;i<3;i++){assertEquals(i,parts.get(i).first);assertEquals(1,parts.get(i).pages);}
    }
    @Test public void consecutivePagesCanStayTogether() {
        List<PdfSplit.Part> parts=PdfSplit.parts(20,new int[]{17,2,1});
        assertEquals(17,parts.get(1).first);assertEquals(2,parts.get(1).pages);assertEquals(19,parts.get(2).first);
        assertEquals(1,PdfSplit.parts(4,new int[]{4}).size());
    }
    @Test public void rejectsLostExtraOrEmptyPages() {
        for(int[] sizes:new int[][]{{},{1,1},{1,1,2},{0,3},{-1,4},{Integer.MAX_VALUE,Integer.MAX_VALUE}}){
            try{PdfSplit.parts(3,sizes);fail("Accepted an invalid split");}catch(IllegalArgumentException expected){}
        }
    }
    @Test public void pageHashesAreStableAndDistinct() throws Exception {
        Set<String> seen=new HashSet<>();
        for(PdfSplit.Part part:PdfSplit.parts(4,new int[]{1,2,1})){String hash=PdfSplit.hash("file",part);assertTrue(hash.matches("[0-9a-f]{64}"));assertTrue(seen.add(hash));assertEquals(hash,PdfSplit.hash("file",part));}
        assertTrue(seen.add(PdfSplit.hash("other",new PdfSplit.Part(0,1))));
    }
}
