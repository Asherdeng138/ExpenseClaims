package com.asher.baozhang;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;
import org.json.JSONObject;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

final class ReceiptStore extends SQLiteOpenHelper {
    static final Set<String> CATEGORIES=new HashSet<>(Arrays.asList("市内交通（地铁）","市外交通","出差餐补","办公用品","客户招待"));
    static final Set<String> CURRENCIES=new HashSet<>(Arrays.asList("GBP","EUR","CNY"));
    /** Trip country codes; the same list as TRIP_COUNTRIES in parser.js (checked by tests/android-migration.test.cjs). */
    static final Set<String> COUNTRIES=new HashSet<>(Arrays.asList("GB","CN","NL","BE","LU","DE","FR","CH","PL","IT","AT","GR","ES","IE","PT","FI","CZ","SK","HU","SE","DK","NO","IS","RS","RO","BG","RU","ZA","HR","IL"));
    ReceiptStore(Context c){super(c,"receipts.db",null,3);}
    @Override public void onCreate(SQLiteDatabase db){
        db.execSQL("CREATE TABLE receipts(id TEXT PRIMARY KEY,date TEXT NOT NULL,amountMinor INTEGER NOT NULL CHECK(amountMinor>0),currency TEXT NOT NULL,category TEXT NOT NULL,merchant TEXT NOT NULL,location TEXT NOT NULL,note TEXT NOT NULL,ocr TEXT NOT NULL,documents TEXT NOT NULL,createdAt INTEGER NOT NULL,updatedAt INTEGER NOT NULL,archivedAt INTEGER NOT NULL DEFAULT 0,deletedAt INTEGER NOT NULL DEFAULT 0)");
        db.execSQL("CREATE INDEX receipt_date ON receipts(date)");
        db.execSQL("CREATE TABLE days(date TEXT PRIMARY KEY,type TEXT NOT NULL,country TEXT NOT NULL DEFAULT '')");
    }
    // v1→v2 adds archive/trash columns; v2→v3 adds the trip country of a business day ('' means the UK).
    @Override public void onUpgrade(SQLiteDatabase db,int a,int b){
        if(a<1||b!=3||a>=b)throw new IllegalStateException("不支持的数据版本");
        if(a<2){db.execSQL("ALTER TABLE receipts ADD COLUMN archivedAt INTEGER NOT NULL DEFAULT 0");db.execSQL("ALTER TABLE receipts ADD COLUMN deletedAt INTEGER NOT NULL DEFAULT 0");}
        db.execSQL("ALTER TABLE days ADD COLUMN country TEXT NOT NULL DEFAULT ''");
    }
    synchronized JSONArray list() throws Exception {
        JSONArray out=new JSONArray();
        try(Cursor c=getReadableDatabase().rawQuery("SELECT * FROM receipts ORDER BY date DESC,createdAt DESC",null)){
            while(c.moveToNext()){
                JSONObject r=new JSONObject();
                for(String k:new String[]{"id","date","currency","category","merchant","location","note","ocr"})r.put(k,c.getString(c.getColumnIndexOrThrow(k)));
                for(String k:new String[]{"amountMinor","createdAt","updatedAt","archivedAt","deletedAt"})r.put(k,c.getLong(c.getColumnIndexOrThrow(k)));
                r.put("documents",new JSONArray(c.getString(c.getColumnIndexOrThrow("documents"))));out.put(r);
            }
        }return out;
    }
    synchronized JSONObject get(String id) throws Exception {JSONArray all=list();for(int i=0;i<all.length();i++)if(all.getJSONObject(i).getString("id").equals(id))return all.getJSONObject(i);throw new IllegalArgumentException("发票不存在");}
    synchronized JSONObject save(JSONObject r) throws Exception {
        String date=r.getString("date");if(!date.matches("\\d{4}-\\d{2}-\\d{2}")||!LocalDate.parse(date).toString().equals(date))throw new IllegalArgumentException("日期格式不正确");
        String amount=r.getString("amount");if(!amount.matches("\\d{1,9}(\\.\\d{1,2})?"))throw new IllegalArgumentException("金额最多两位小数");
        long minor=new BigDecimal(amount).movePointRight(2).longValueExact();if(minor<=0)throw new IllegalArgumentException("金额必须大于 0");
        if(!CATEGORIES.contains(r.getString("category")))throw new IllegalArgumentException("分类无效");
        if(!r.optBoolean("confirmed"))throw new IllegalArgumentException("请先确认发票信息");
        String merchant=r.getString("merchant").trim();if(merchant.isEmpty()||merchant.length()>200)throw new IllegalArgumentException("请填写商家或交通运营方（最多200字）");
        if(r.optString("location").length()>200||r.optString("note").length()>2000)throw new IllegalArgumentException("所在地或备注过长");
        String currency=r.optString("currency","GBP");if(!CURRENCIES.contains(currency))throw new IllegalArgumentException("货币无效");
        if(currency.equals("CNY")&&onTripOutsideChina(date))throw new IllegalArgumentException("汇率功能还未上线，人民币目前只能用于中国出差，请改用出差国家的货币");
        JSONArray docs=r.getJSONArray("documents");if(docs.length()==0||docs.length()>30)throw new IllegalArgumentException("每张发票需要1至30个附件");
        String id=r.optString("id","");long now=System.currentTimeMillis(),created=now,archived=0;
        if(id.isEmpty()){id=r.optString("pendingId",UUID.randomUUID().toString());if(!id.matches("[a-fA-F0-9-]{36}"))throw new IllegalArgumentException("草稿编号无效");JSONArray all=list();for(int i=0;i<all.length();i++){JSONObject old=all.getJSONObject(i);if(id.equals(old.getString("id"))){if(old.optLong("deletedAt")>0)throw new IllegalArgumentException("请先从回收站恢复发票");created=old.getLong("createdAt");archived=old.optLong("archivedAt");break;}}}else {JSONObject old=get(id);if(old.optLong("deletedAt")>0)throw new IllegalArgumentException("请先从回收站恢复发票");created=old.getLong("createdAt");archived=old.optLong("archivedAt");}
        ContentValues cv=new ContentValues();cv.put("id",id);cv.put("date",date);cv.put("amountMinor",minor);cv.put("currency",currency);cv.put("category",r.getString("category"));cv.put("merchant",merchant);cv.put("location",r.optString("location"));cv.put("note",r.optString("note"));cv.put("ocr",r.optString("ocr"));cv.put("documents",docs.toString());cv.put("createdAt",created);cv.put("updatedAt",now);cv.put("archivedAt",archived);cv.put("deletedAt",0);
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();try{db.insertWithOnConflict("receipts",null,cv,SQLiteDatabase.CONFLICT_REPLACE);db.setTransactionSuccessful();}finally{db.endTransaction();}
        return get(id);
    }
    /** No exchange rates yet: renminbi is only for trips to China. An empty country is the UK. */
    private boolean onTripOutsideChina(String date){try(Cursor c=getReadableDatabase().rawQuery("SELECT 1 FROM days WHERE date=? AND type='business' AND country<>'CN'",new String[]{date})){return c.moveToFirst();}}
    static final long RETENTION_MS=30L*24*60*60*1000;
    synchronized void archive(Set<String> ids) throws Exception {
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();try{for(String id:ids){JSONObject r=get(id);if(r.optLong("deletedAt")>0)throw new IllegalArgumentException("发票已在回收站");ContentValues v=new ContentValues();v.put("archivedAt",r.optLong("archivedAt")>0?r.getLong("archivedAt"):System.currentTimeMillis());db.update("receipts",v,"id=?",new String[]{id});}db.setTransactionSuccessful();}finally{db.endTransaction();}
    }
    // Bound updates keep large selections atomic without building an unbounded IN clause.
    synchronized void lifecycle(Set<String> ids, String action) {
        if(ids.isEmpty() || ids.size()>1000) throw new IllegalArgumentException("选择无效");
        long now=System.currentTimeMillis();
        ContentValues values=new ContentValues();
        String condition, error;
        switch(action) {
            // From All receipts, preserve archivedAt so recovery returns each
            // receipt to its original state, even in mixed month selections.
            case "trashSaved":
                values.put("deletedAt",now);
                condition="deletedAt=0";
                error="发票已在回收站";
                break;
            case "trash":
                values.put("deletedAt",now);
                condition="archivedAt>0 AND deletedAt=0";
                error="只能从归档区移入回收站";
                break;
            case "recover":
                values.put("deletedAt",0);
                condition="deletedAt>"+(now-RETENTION_MS);
                error="恢复期限已到，请刷新回收站";
                break;
            case "unarchive":
                values.put("archivedAt",0);
                condition="archivedAt>0 AND deletedAt=0";
                error="请先恢复发票";
                break;
            case "purgeTrash":
                // Make the selected trash immediately eligible for the normal, reference-safe
                // cleanup. Interrupted file removal is retried by maintenance or on startup.
                values.put("deletedAt",now-RETENTION_MS);
                condition="deletedAt>0";
                error="只能永久删除回收站内的票据";
                break;
            default: throw new IllegalArgumentException("操作无效");
        }
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try {
            for(String id:ids) {
                if(db.update("receipts",values,"id=? AND "+condition,new String[]{id})!=1)
                    throw new IllegalArgumentException(error);
            }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
    synchronized void delete(String id){getWritableDatabase().delete("receipts","id=?",new String[]{id});}
    synchronized JSONObject days() throws Exception {
        JSONObject out=new JSONObject();try(Cursor c=getReadableDatabase().rawQuery("SELECT date,type FROM days",null)){while(c.moveToNext())out.put(c.getString(0),c.getString(1));}return out;
    }
    synchronized JSONObject countries() throws Exception {
        JSONObject out=new JSONObject();try(Cursor c=getReadableDatabase().rawQuery("SELECT date,country FROM days WHERE type='business' AND country<>''",null)){while(c.moveToNext())out.put(c.getString(0),c.getString(1));}return out;
    }
    synchronized void markDays(String from,String to,String type,String country){
        LocalDate a=LocalDate.parse(from),b=LocalDate.parse(to);
        if(b.isBefore(a)||a.plusYears(2).isBefore(b))throw new IllegalArgumentException("日期范围须在两年以内");
        if(!Arrays.asList("business","office","holiday","").contains(type))throw new IllegalArgumentException("日历状态无效");
        if(type.equals("business")&&!COUNTRIES.contains(country))throw new IllegalArgumentException("出差国家无效");
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();try{
            for(LocalDate d=a;!d.isAfter(b);d=d.plusDays(1)){
                if(type.isEmpty())db.delete("days","date=?",new String[]{d.toString()});
                else {ContentValues v=new ContentValues();v.put("date",d.toString());v.put("type",type);v.put("country",type.equals("business")?country:"");db.insertWithOnConflict("days",null,v,SQLiteDatabase.CONFLICT_REPLACE);}
            }db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
}
