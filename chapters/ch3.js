// Chapter 3: Storage and Retrieval
// Authoring guide: docs/AUTHORING.md
DDIA.registerChapter({
  id: "ch3",
  part: 1,
  number: 3,
  title: "Storage and Retrieval",
  tagline: "How databases lay out bytes: logs vs pages for fast lookups, rows vs columns for analytics, and what each choice costs.",
  overview: `<p>A database has to lay out your bytes on disk or in memory, then find them again. You will rarely write a storage engine, but you constantly <strong>choose and tune</strong> one. That choice affects write throughput, p99 latency, disk costs and the queries you can run well. For transactional work, the chapter compares two families. <strong>Log-structured</strong> engines append to files and merge them in the background. Bitcask, LevelDB, RocksDB and Cassandra work this way. <strong>Page-oriented</strong> engines update B-trees in place, as PostgreSQL, InnoDB and SQL Server do. For analytics, it adds a third layout: <strong>column-oriented</strong> storage.</p>
<p><strong>Every index speeds up reads and slows down writes</strong>. That is the chapter's central trade-off. Appending is the cheapest write because sequential I/O is much faster than seeking to scattered pages. Without an index, though, a read must scan the whole log. Each design buys back read speed with RAM, background rewriting, extra space, or a mix of all three. The chapter calls these costs <a href="#/ch3/learn/lsm-vs-btree">write, read and space amplification</a>. No engine avoids all three. You pick the engine whose costs your workload minds least.</p>
<p>The ideas build on each other. A <a href="#/ch3/learn/log-and-hash-index">log with an in-memory hash index</a> gives fast writes and point reads, but every key must fit in RAM and range queries don't work. <a href="#/ch3/learn/sstables-and-lsm-trees">Sorting the segments</a> fixes both problems and leads to the LSM-tree. <a href="#/ch3/learn/bloom-filters-and-compaction">Bloom filters and compaction</a> then make it practical. <a href="#/ch3/learn/b-trees">B-trees</a> take the opposite approach: they overwrite fixed-size pages, so they need a <a href="#/ch3/learn/write-ahead-log">write-ahead log</a> to survive crashes. Next come <a href="#/ch3/learn/other-indexes">secondary, multi-dimensional, full-text and in-memory indexes</a>. The chapter then turns to analytics. <a href="#/ch3/learn/oltp-vs-olap">Analytic queries</a> scan billions of rows but use only a few columns. Warehouses therefore use star schemas, <a href="#/ch3/learn/column-storage">column storage and compression</a>, and LSM-style <a href="#/ch3/learn/column-writes-and-cubes">write buffering and precomputed aggregates</a>.</p>`,

  // ------------------------------------------------------------------
  // CONCEPTS (teaching order, grouped by deep-dive section)
  // ------------------------------------------------------------------
  concepts: [
    // --- log-and-hash-index ---
    {
      id: "log-structured-storage",
      term: "Log-structured storage",
      def: `A log-structured engine stores data in <strong>append-only logs</strong>. Every write adds a record at the end, including updates and deletes (written as tombstones), and nothing already written is ever modified. Here, "log" means the data's own record sequence, not application logs. Because old versions pile up, the engine closes files into segments and <strong>compacts</strong> them in the background, which means merging them to drop overwritten values.`,
      problem: `Update-in-place engines must seek to scattered disk locations. A crash during an overwrite can also leave a half-written record. Appending makes every write sequential and leaves old data untouched.`,
      why: `The design follows the disk. On an HDD, a random write pays a seek plus rotational delay of several milliseconds. That caps one disk at roughly 100–200 random writes per second, while sequential writes stream at 100+ MB/s. SSDs also prefer large sequential writes. Flash erases whole blocks, so small scattered overwrites force the drive to garbage-collect them. Immutability simplifies crash recovery because no record is half-overwritten. It also simplifies concurrency because closed segments can be read without locks. The trade-off is that reads need an index, and the disk needs regular compaction.`,
      ex: `Bitcask (Riak), LevelDB, RocksDB, Cassandra, HBase and Lucene's segments are all log-structured. Kafka stores each partition as append-only segment files. Compacted topics (<code>cleanup.policy=compact</code>) keep only the latest record per key. SSD firmware, called the flash translation layer, is also log-structured internally.`,
      section: "log-and-hash-index",
    },
    {
      id: "database-index",
      term: "Index (and its write cost)",
      def: `An index is an extra structure <strong>derived from the primary data</strong> that finds records without scanning everything. It changes query speed, not query results, and must be updated on every write, so <strong>indexes speed up reads and slow down writes</strong>.`,
      problem: `An append-only log makes writes O(1) but reads O(n). Scanning a 50 GB log at about 500 MB/s takes about 100 seconds per lookup, and the file only grows.`,
      why: `This is the chapter's basic trade-off. Every insert and delete must maintain each index. So must every update that touches an indexed column, and each index change also goes in the WAL. Databases therefore don't index everything by default. Choose indexes from your actual query patterns. A hash map, an SSTable's sparse index, a B-tree and a column store's sort order are all indexes in this sense.`,
      ex: `In PostgreSQL, <code>CREATE INDEX ON users (email)</code> changes a login from a sequential scan of every row into a descent through 3–4 B-tree pages. Use <code>pg_stat_user_indexes</code> with <code>idx_scan = 0</code> to find indexes that tax every write but serve no reads.`,
      section: "log-and-hash-index",
    },
    {
      id: "sequential-vs-random-io",
      term: "Sequential vs random I/O",
      def: `Sequential I/O accesses contiguous bytes in order, while random I/O jumps between scattered locations. On an HDD, random access pays a mechanical <strong>seek plus rotation</strong> of several ms, while sequential I/O streams at 100+ MB/s. SSDs narrow the gap, but small random writes still cause internal garbage collection and wear.`,
      problem: `Engines that overwrite scattered locations are limited by seeks. One HDD handles about 100–200 random writes per second. Turning writes into appends unlocked much higher write throughput.`,
      why: `This hardware fact drives the first half of the chapter. Log-structured engines turn random writes into sequential ones. B-trees use large pages and shallow trees, so a lookup needs only a few random reads. Even NVMe SSDs that handle hundreds of thousands of random IOPS benefit from large sequential writes. Flash can only be erased in big blocks. So small scattered overwrites make the drive copy data internally, causing flash-level write amplification and earlier wear.`,
      ex: `Kafka's design documentation cites a six-disk 7200 rpm RAID-5 array. It achieved about 600 MB/s of linear writes but only about 100 KB/s of random writes, a gap of over 6000x. That's why Kafka writes partitions as append-only files and relies on the OS page cache.`,
      section: "log-and-hash-index",
    },
    {
      id: "hash-index",
      term: "Hash index",
      def: `A hash index is an <strong>in-memory map from each key to the byte offset</strong> of its newest value in an append-only file. A write appends a record and updates the map. A read needs one hash lookup plus at most one disk read, or none if the OS page cache holds the block. The book gives each data segment its own map, checked newest first. Bitcask instead has one map for all segments, its keydir, whose entries also name the file.`,
      problem: `Without an index, every read of an append-only log must scan the whole file: O(n).`,
      why: `A hash index is about as fast as point lookups get. It suits many updates to a modest number of keys, such as key = video URL and value = play count. A production engine needs a binary, length-prefixed record format and tombstones for deletes. It also needs background merging of closed segments and a single writer thread. A CRC per record detects torn records after a crash. <strong>Hint files</strong> are on-disk snapshots of a segment's keys and offsets, so a restart need not read every value. The limits are firm. <strong>Every key must fit in RAM</strong> because an on-disk hash map needs random I/O and is expensive to grow. <strong>Range queries are hopeless</strong> because hashing scatters neighboring keys. "All keys from user:1000 to user:2000" becomes one lookup per key.`,
      ex: `Bitcask is Riak's default storage backend. Its in-memory "keydir" maps every key to a file id, offset and value size. Merges rewrite only live values and write hint files. Redis's main dictionary and MySQL's MEMORY engine are in-memory hash indexes. PostgreSQL also has on-disk hash indexes, crash-safe since version 10, but B-trees remain its default.`,
      section: "log-and-hash-index",
    },

    // --- sstables-and-lsm-trees ---
    {
      id: "sstable",
      term: "SSTable (Sorted String Table)",
      def: `An SSTable is an <strong>immutable</strong> segment file with key-value pairs <strong>sorted by key</strong> and each key appearing at most once. It is written once, sequentially, then never modified. Records live in compressible blocks of a few KB, and a sparse index points to the block starts.`,
      problem: `Hash-indexed segments need every key in RAM and can't serve range queries. Merging them also needs hash lookups. Sorting the segments fixes all three problems.`,
      why: `Sorting buys three things. (1) <strong>Merging</strong> works like the merge step of mergesort: stream the inputs side by side, write the smallest key, and keep the newest segment's value on ties. Memory use doesn't depend on file size. (2) A <strong>sparse index</strong> is enough because the indexed keys on either side bracket a key's location. (3) <strong>Ranges are contiguous</strong> on disk, and sorted blocks compress well. Immutability means readers need no locks. A merged file atomically replaces its inputs.`,
      ex: `The name comes from Google's Bigtable paper (2006). LevelDB and RocksDB <code>.sst</code> files, Cassandra SSTables and HBase HFiles belong to the same family. Each has a per-file block index and Bloom filter.`,
      section: "sstables-and-lsm-trees",
    },
    {
      id: "sparse-index",
      term: "Sparse index",
      def: `A sparse index is an in-memory index that holds <strong>only one key per block</strong> of a sorted file, with a block every few KB. A lookup finds the two indexed keys that bracket the target, then reads and scans that block. For example, "length" lies in the block starting at "lemon" (@4096) because the next starts at "lid" (@8192).`,
      problem: `A hash index must keep every key in RAM. That doesn't scale to billions of keys.`,
      why: `Memory scales with the number of blocks, not keys. With 4 KB blocks of 100-byte records, one entry covers about 40 keys. A read scans a whole block anyway, so the block can be compressed to save disk space and I/O bandwidth. This works only because the file is sorted. In a hash-ordered file, a missing key could be anywhere.`,
      ex: `ClickHouse's primary index is sparse, with one entry per granule of 8,192 rows by default. Kafka keeps a sparse offset index per log segment, with one entry every 4 KB of log by default. Every LevelDB/RocksDB SSTable ends with an index block holding one entry per data block.`,
      section: "sstables-and-lsm-trees",
    },
    {
      id: "memtable",
      term: "Memtable",
      def: `A memtable is the in-memory, <strong>sorted</strong> structure that absorbs writes in an LSM engine. LevelDB and RocksDB use a skip list, while the book describes a balanced tree such as a red-black or AVL tree. At a size threshold, the memtable is sequentially written as an immutable SSTable and replaced by a fresh one. A WAL protects it from crashes.`,
      problem: `Writes arrive in random key order, but SSTables must be sorted. Sorting in place on disk would require random writes.`,
      why: `The memtable turns random-order writes into sequential I/O. Inserting into a sorted in-memory structure is cheap. In the book it fills at a few MB, and RocksDB's default write buffer is 64 MB. When it fills, it is frozen and flushed as one sequential SSTable write while a new memtable takes incoming writes. It is also the cheapest place to read recent data. RAM is lost in a crash, so every write is first appended to a write-ahead log (commit log). That log's only job is to rebuild the memtable, and it is discarded after the memtable is flushed.`,
      ex: `LevelDB and RocksDB use a skip list by default. Cassandra uses a concurrent skip list, and version 5.0 added trie-based memtables. HBase calls its memtable the MemStore. The term itself comes from Bigtable (2006).`,
      section: "sstables-and-lsm-trees",
    },
    {
      id: "lsm-tree",
      term: "LSM-tree (log-structured merge-tree)",
      def: `An LSM-tree (log-structured merge-tree) is a storage engine built from a <strong>memtable plus a set of SSTables</strong>. Writes go to a WAL and the memtable, full memtables flush to new SSTables, and background <strong>compaction</strong> merges the SSTables. A point read checks the memtable, then SSTables from newest to oldest. In key-value engines such as LevelDB and RocksDB it stops at the first version found. A range scan merges the memtable and every SSTable whose key range overlaps, so the newest version of each key wins.`,
      problem: `How do you create sorted files when writes arrive in random order, without doing random disk writes? Buffer and sort in memory, flush sequentially, then merge in the background.`,
      why: `Writes are sequential and cheap, giving high write throughput. Data compresses well and is rewritten regularly, so there's little fragmentation. Reads may touch several files. This is read amplification, and Bloom filters reduce it for point lookups only. Compaction repeatedly rewrites data, causing write amplification. It also competes with foreground I/O, which shows up in tail latency. Range scans must merge every overlapping sorted run. <strong>Space amplification depends on the compaction strategy</strong>: about 1.1x for leveled in steady state, and often 2x or more for size-tiered in the worst case. Cassandra differs from pure key-value LSMs because a row's cells can be spread across SSTables. A read merges cells from every SSTable that may hold the partition, reconciling them by timestamp.`,
      ex: `Patrick O'Neil et al. described the LSM-tree in 1996, and Google's Bigtable (2006) coined memtable and SSTable. LevelDB (Google, 2011) and RocksDB are embeddable engines. RocksDB is Facebook's LevelDB fork, open-sourced in 2013 and used in MyRocks, TiKV, Kafka Streams and Flink. Cassandra, ScyllaDB, HBase and CockroachDB's Pebble use the same design. Lucene's segments follow the same pattern.`,
      section: "sstables-and-lsm-trees",
    },

    // --- bloom-filters-and-compaction ---
    {
      id: "bloom-filter",
      term: "Bloom filter",
      def: `A Bloom filter is a compact probabilistic set built from an <strong>m-bit array and k hash functions</strong>. Adding a key sets k bits, and a query checks those bits. Any 0 means <strong>definitely absent</strong>; all 1s mean "maybe present". False positives happen, but <strong>false negatives never do</strong>. A standard filter can't delete keys because clearing a bit could hide another key.`,
      problem: `An LSM-tree lookup for a key that doesn't exist checks the memtable and then every SSTable. That is the worst-case read.`,
      why: `About <strong>10 bits per key with k ≈ 7 gives roughly 1% false positives</strong>. Exactly 1% needs ≈ 9.6 bits per key. With a filter per file, most SSTables that don't hold the key are ruled out without touching disk. A false positive costs one wasted read, never a wrong answer. Each SSTable gets its own filter when written by a flush or compaction, and filters stay in RAM. 1 billion keys at 1% need about 1.2 GB. <strong>Tombstoned keys go into the filter too</strong>. Otherwise, a read would skip the file holding the tombstone and return an older, deleted value. Filters do nothing for range scans, except prefix filters when the range shares a key prefix.`,
      ex: `Burton Bloom published the idea in 1970, and Bigtable used per-SSTable Bloom filters in 2006. LevelDB's documentation suggests 10 bits per key. Cassandra exposes <code>bloom_filter_fp_chance</code> per table. RocksDB and HBase also keep a filter per file. RocksDB can optionally build prefix filters that help scans over one key prefix.`,
      section: "bloom-filters-and-compaction",
    },
    {
      id: "compaction",
      term: "Compaction",
      def: `Compaction is a background process that <strong>merges SSTables (or segments) into new files</strong>, keeping only each key's newest version and discarding overwritten values and, when safe, tombstones. Input files keep serving reads until the output is ready, then the new files atomically replace them.`,
      problem: `Append-only storage accumulates overwritten values and tombstones forever. Reads slow as files multiply, and the disk fills.`,
      why: `Compaction limits how many files a read touches, called read amplification. It also limits dead data on disk, called space amplification. The price is write amplification: compaction rewrites data using disk bandwidth that foreground reads and writes need. This causes p99 latency spikes. The strategy, <strong>size-tiered, leveled or time-window</strong>, sets the balance. A tombstone can be dropped only when no older copy of its key can exist below it, for example at the bottom level. If writes outpace compaction, debt builds up. The book notes that SSTable engines typically don't throttle writes. Modern RocksDB does: when L0 or pending compaction grows too large, it slows and then stops writes in a "write stall".`,
      ex: `LevelDB and RocksDB use leveled compaction; RocksDB also offers "universal", a tiered variant. HBase runs minor and major compactions. Cassandra offers SizeTiered, Leveled and TimeWindow strategies, and added the Unified Compaction Strategy in 5.0. Bitcask's merge applies the same idea to hash-indexed segments. Kafka's log cleaner applies it to compacted message logs.`,
      section: "bloom-filters-and-compaction",
    },
    {
      id: "tombstone",
      term: "Tombstone",
      def: `A tombstone is a <strong>deletion marker</strong> appended instead of erasing data. Reads that reach it return "not found". Later, compaction drops the marker together with the older values it hides, once no older copy can remain (and, in replicated stores, after a grace period).`,
      problem: `Append-only, immutable files can't erase a value in place. Without a marker, an older copy in another file would reappear on reads.`,
      why: `A delete is therefore a write. It costs space and read time until compaction: a range scan over heavily deleted data still steps over every tombstone. In a replicated store, the tombstone must outlive the time replicas need to learn about the delete. Otherwise, a replica that missed it can resurrect the value during repair (Chapter 5).`,
      ex: `Cassandra keeps tombstones for <code>gc_grace_seconds</code>, 864,000 s or 10 days by default. It warns when a query scans 1,000 tombstones and aborts the query at 100,000. Discord (2017) described a channel where nearly all messages had been deleted. Reads scanned millions of tombstones, causing long GC pauses, until Discord shortened the tombstone lifespan and changed its queries. In Kafka compacted topics, a record with a null value is the tombstone.`,
      section: "bloom-filters-and-compaction",
    },
    {
      id: "size-tiered-vs-leveled",
      term: "Size-tiered vs leveled compaction",
      def: `<strong>Size-tiered</strong> compaction merges similar-sized SSTables into larger ones: fewer rewrites, but more files per read and more space for duplicates. <strong>Leveled</strong> compaction keeps each level (L1, L2, ...) as one sorted run of small non-overlapping files, with each level about 10x larger than the one above. It merges incrementally, one file into the overlapping files of the next level: about one file per level per read, less space, more rewriting. Freshly flushed files land in L0, where they may overlap.`,
      problem: `Merging everything after every flush is too expensive. Merging too lazily leaves reads checking many files and fills the disk with dead data.`,
      why: `You choose which amplification to pay. <strong>Size-tiered</strong> has lower write amplification, but a point read may check several overlapping runs per tier. Space amplification is often 2x or more in the worst case. A big merge also temporarily needs free space about equal to its inputs. With <strong>leveled</strong>, a point read checks every L0 file whose range covers the key, then at most one file per deeper level. Steady-state space amplification is about 1.1x. But data is rewritten on its way down. In the worst case, each level costs about the size ratio (~10); totals of 10–30x are commonly reported. <strong>Time-window</strong> compaction suits append-only time series with TTLs because whole expired files are dropped without rewriting.`,
      ex: `LevelDB and RocksDB are leveled by default, and RocksDB's <code>max_bytes_for_level_multiplier</code> is 10. HBase is size-tiered. Cassandra offers SizeTieredCompactionStrategy (long its default), LeveledCompactionStrategy and TimeWindowCompactionStrategy. Since 5.0, it also offers the Unified Compaction Strategy, which can behave like either.`,
      section: "bloom-filters-and-compaction",
    },

    // --- b-trees ---
    {
      id: "b-tree",
      term: "B-tree",
      def: `A B-tree is a balanced tree of <strong>fixed-size pages</strong>: traditionally 4 KB, 8 KB in PostgreSQL and SQL Server, 16 KB by default in InnoDB, and 4 KB by default in SQLite. Pages refer to each other by page number. Internal pages hold keys and child references, with each child covering a contiguous key range. Leaf pages hold keys with values or row references. A lookup reads one page per level from the root, and updates <strong>overwrite pages in place</strong>. Most databases use the <strong>B+tree</strong> variant: values live only in the leaves, and sibling leaves are linked for range scans.`,
      problem: `We need a sorted on-disk index for data far larger than RAM. It must support updates and answer point and range lookups with a small, predictable number of disk reads.`,
      why: `With a <strong>branching factor of several hundred</strong>, 3–4 levels cover almost any database. Four levels of 4 KB pages with 500 children each address up to 256 TB. Upper levels stay cached, so a lookup typically costs 1–2 real disk reads. Latency is predictable because no background merge competes for the disk. One structure serves equality, ranges, prefixes and ORDER BY. Each key lives in exactly one place, which makes range locks easy (Chapter 7). The costs are real: each change rewrites a whole page plus a WAL record. Splits leave pages partly empty, about 69% full on average under random inserts. Overwriting in place needs a WAL plus latches.`,
      ex: `Rudolf Bayer and Edward McCreight introduced B-trees in 1970, publishing in 1972. Douglas Comer's 1979 survey already called them ubiquitous. PostgreSQL's nbtree, InnoDB's clustered tables, SQL Server, Oracle and MongoDB's WiredTiger engine all use B+tree variants. PostgreSQL's nbtree is a Lehman–Yao B-link tree with 8 KB pages, and InnoDB's clustered tables use 16 KB pages. SQLite uses B+trees for tables and plain B-trees for indexes.`,
      section: "b-trees",
    },
    {
      id: "page-split",
      term: "Page split and branching factor",
      def: `When a B-tree page lacks room for a new key, it <strong>splits</strong> into two roughly half-full pages and adds a separator key to its parent. The parent may split too, up to the root; a root split is the only way the tree grows taller. The <strong>branching factor</strong>, meaning child pointers per page, is usually several hundred and keeps trees 3–4 levels deep. In a B+tree, a leaf split <em>copies</em> the right leaf's first key into the parent, while an internal split <em>moves</em> its middle key up.`,
      problem: `Fixed-size pages fill up. The tree must grow without becoming unbalanced, so every lookup still needs only a few page reads.`,
      why: `Splits keep every leaf at the same depth, so lookups stay cheap as data grows. But one logical insert can rewrite three or more pages: the old leaf, new leaf, parent, and sometimes pages up to the root. That is why the WAL exists. Split pages are also left partly empty. <strong>Insert order matters</strong>. Sequential keys always split the rightmost leaf and leave nearly full pages behind, about 15/16 full in InnoDB. Random keys such as UUIDv4 split pages throughout the tree. Pages end up between 1/2 and 15/16 full, and writes spread over the whole index. Shorter separator keys, called key abbreviation, raise the branching factor.`,
      ex: `Random versus sequential primary keys in MySQL InnoDB is the classic case. RFC 9562 (2024) standardized UUIDv7. Its leading timestamp bits make new ids roughly time-ordered, partly to improve index locality. PostgreSQL B-tree indexes have a <code>fillfactor</code>, defaulting to 90%, that leaves room in each leaf for later inserts.`,
      section: "b-trees",
    },

    // --- write-ahead-log ---
    {
      id: "write-ahead-log-redo-log",
      term: "Write-ahead log (WAL) / redo log",
      def: `A write-ahead log is an append-only file that records every page modification <strong>before</strong> the pages themselves change. The rule has two halves. <strong>Log before data</strong> means no page may reach disk before the log record describing its change. <strong>Commit after log</strong> means a transaction is acknowledged only after its commit record is durable (fsynced). After a crash, the database replays, or redoes, the log from the last checkpoint.`,
      problem: `One B-tree insert can overwrite several pages. A crash between those writes corrupts the tree, leaving orphan pages or lost keys. The lost keys can be old, long-committed data.`,
      why: `The WAL makes multi-page updates all-or-nothing, such as a split touching the old leaf, new leaf and parent. Dirty pages can then be flushed lazily in any order. Each log record has a <strong>log sequence number (LSN)</strong>. Each page stores the LSN of its last applied change, so redo skips changes the page already has. Redo is therefore idempotent, meaning replaying a record twice does no harm, so a crash during recovery is harmless. <strong>Checkpoints</strong> bound recovery time and let old log be recycled. <strong>Group commit</strong> shares one fsync across many transactions. Torn pages need extra protection through full page images or a doublewrite buffer. The same log also serves replication (Chapter 5) and change data capture (Chapter 11).`,
      ex: `PostgreSQL's WAL feeds crash recovery, streaming replication and point-in-time recovery. InnoDB pairs a redo log with a doublewrite buffer. SQLite offers a rollback journal or, since 3.7.0 (2010), WAL mode. LSM engines use one too: RocksDB's WAL and Cassandra's commit log exist only to rebuild the memtable. ARIES (IBM, 1992) is the classic recovery algorithm. It redoes history, then undoes uncommitted transactions (Chapter 7). PostgreSQL's 2018 "fsyncgate" showed that durability also depends on fsync telling the truth.`,
      section: "write-ahead-log",
    },
    {
      id: "torn-page",
      term: "Torn page",
      def: `A torn page is a page write interrupted by power loss, leaving part new and part old. Database pages are 8–16 KB, larger than the 512 B–4 KB units that hardware writes atomically. Engines detect torn pages with page checksums. They defend against them with full page images in the WAL (PostgreSQL <code>full_page_writes</code>) or a doublewrite buffer (InnoDB).`,
      problem: `Redo records describe changes to an intact page. A small delta can't repair a half-written page.`,
      why: `Checksums alone only <em>detect</em> the damage. Repair needs an intact copy of the page, followed by log replay on top of that copy. The copy costs extra writes. In PostgreSQL, WAL volume spikes right after each checkpoint because the first change to every page logs the whole page.`,
      ex: `PostgreSQL's <code>full_page_writes</code> is on by default. It logs a full image of each page the first time it changes after a checkpoint. The documentation says it may be safe to turn off on file systems that prevent partial page writes, such as ZFS. InnoDB writes each page to the doublewrite area first, then to its real location. During recovery, it restores a torn page from the intact copy.`,
      section: "write-ahead-log",
    },
    {
      id: "copy-on-write-btree",
      term: "Copy-on-write B-tree",
      def: `A copy-on-write B-tree writes each modified page to a new location, writes new copies of its ancestors up to the root, then <strong>atomically switches the root pointer</strong>. The old root still describes a complete, consistent tree.`,
      problem: `Overwriting pages in place needs a WAL for crash safety. It also needs latches to keep readers from seeing half-modified pages. Never overwriting avoids both.`,
      why: `A crash leaves either the old or new root, both consistent, so there's no redo log or torn-page problem. Readers keep using their starting root. They get consistent snapshots without blocking the writer: snapshot isolation (Chapter 7). The costs are that every change rewrites the whole path from leaf to root, and freed pages need garbage collection. Designs such as LMDB also allow only one writer at a time.`,
      ex: `LMDB, used by OpenLDAP, is a copy-on-write B+tree with no WAL and no recovery step. The btrfs file system, named after the B-tree, uses copy-on-write B-trees. CouchDB's append-only B-tree file is another variant. It needs periodic compaction to reclaim old pages.`,
      section: "write-ahead-log",
    },

    // --- lsm-vs-btree ---
    {
      id: "write-amplification",
      term: "Write, read and space amplification",
      def: `<strong>Write amplification</strong> is the bytes written to disk per byte the application wrote, over the data's lifetime. <strong>Read amplification</strong> is the disk reads (or bytes read) per query. <strong>Space amplification</strong> is the bytes on disk per byte of live data. Storage engines trade these three against each other.`,
      problem: `"LSM is faster for writes" is too vague for choosing or tuning an engine. You need each design's actual cost in disk bandwidth, SSD wear and space.`,
      why: `In write-heavy systems, disk write bandwidth is the bottleneck. SSDs also survive only a finite number of program/erase cycles. That means write amplification sets both throughput and hardware lifetime. Consider these illustrative orders of magnitude. A B-tree rewriting a 16 KB page to change one 100-byte row writes about 164x the logical data in the worst case: one update per page flush. With the WAL, that is about 165x. A leveled LSM commonly writes each byte 10–30 times through compaction. Size-tiered writes less but stores more. Caching, batching and configuration change these numbers a lot, so measure your own workload. The <strong>RUM conjecture</strong> (Athanassoulis et al., 2016) says an access method can optimize at most two of read overhead, update overhead and memory (space) overhead.`,
      ex: `RocksDB reports write amplification per level in its compaction statistics. Facebook moved its main MySQL user database (UDB) from compressed InnoDB to MyRocks. Its engineers reported roughly half the storage and lower write amplification. WiscKey (FAST 2016) keeps large values in a separate log, so compaction moves only keys. RocksDB BlobDB, TiKV's Titan and Dgraph's Badger use the same idea.`,
      section: "lsm-vs-btree",
    },

    // --- other-indexes ---
    {
      id: "heap-file",
      term: "Heap file",
      def: `A heap file stores table rows <strong>in no particular order</strong>, and every index points to a row's location by page and slot. Several indexes share one copy of each row, but moving a row requires updating every index or leaving a forwarding pointer.`,
      problem: `With several indexes, storing the full row in each would duplicate data and multiply write costs.`,
      why: `Each index stores only a small pointer, so adding indexes doesn't duplicate rows. The catch is moves. A row that outgrows its slot must relocate, so every index needs fixing or the old slot needs a forwarding pointer. Every index hit also costs one more random read into the heap, unless the index covers the query.`,
      ex: `PostgreSQL tables are heaps, and its indexes point to tuple ids (<code>ctid</code>). PostgreSQL's MVCC never updates a row in place. Every UPDATE writes a new row version, usually at a new ctid, so every index normally gets a new entry. The exception is a HOT (heap-only tuple) update, where no indexed column changed and the same page has room. That write amplification was central to Uber's 2016 post on moving from PostgreSQL to MySQL. SQL Server tables without a clustered index are also heaps. They use forwarding pointers when rows move.`,
      section: "other-indexes",
    },
    {
      id: "clustered-vs-secondary-index",
      term: "Clustered vs secondary index",
      def: `Indexes differ in two independent ways. <strong>Which key?</strong> A <em>primary</em> index uses the unique primary key, one per table; a <em>secondary</em> index uses any other column(s), and its keys need not be unique. <strong>Where does the row live?</strong> With heap files, every index points to the row's location. In a <em>clustered</em> index, the index leaves store the row itself, so the table <em>is</em> the index. A table has at most one clustered index. Its secondary indexes then use the clustering key, not a location, to find rows.`,
      problem: `Pointing from an index into a heap file costs an extra read per index hit. Storing the row inside the index removes that hop but makes secondary indexes heavier.`,
      why: `Clustering makes primary-key lookups and range scans one tree descent ending at the row. Secondary indexes stay valid when rows move because they store the key rather than a location. The price is <strong>two B-tree descents</strong> for a secondary lookup: first the secondary index to the primary key, then the clustered index. A wide primary key also bloats every secondary index. Covering indexes (INCLUDE) remove the second hop for hot queries.`,
      ex: `InnoDB clusters every table on its primary key, or on the first UNIQUE NOT NULL index, or else on a hidden 6-byte row id. Its secondary indexes store the primary-key value, not a row id. In PostgreSQL, every table is a heap. All indexes point to tuple ids, including the primary key's index. Its <code>CLUSTER</code> command reorders the heap once but doesn't maintain that order. SQL Server lets you choose one clustered index per table.`,
      section: "other-indexes",
    },
    {
      id: "covering-index",
      term: "Covering index",
      def: `A covering index also stores some <strong>non-key columns</strong> (for example with <code>INCLUDE</code> in PostgreSQL or SQL Server). A query that needs only those columns is answered from the index alone, which is called an <strong>index-only scan</strong>.`,
      problem: `Otherwise every secondary-index hit costs an extra random read into the heap file or clustered index.`,
      why: `It sits between a pure pointer index and a clustered index. Hot queries skip the extra hop. The cost is more storage and write work because the copied columns must stay transactionally consistent with the table. In PostgreSQL, index-only scans also depend on the visibility map. Rows on pages changed since the last VACUUM still need a heap check.`,
      ex: `SQL Server has had included columns since 2005. PostgreSQL added index-only scans in 9.2 (2012) and <code>CREATE INDEX ... INCLUDE</code> in 11 (2018). <code>CREATE INDEX ON orders (customer_id) INCLUDE (status, total)</code> lists a customer's orders with status and total without touching the table. Every InnoDB secondary index implicitly carries the primary-key columns. Queries needing only those columns are already covered.`,
      section: "other-indexes",
    },
    {
      id: "multi-dimensional-index",
      term: "Concatenated and multi-dimensional indexes",
      def: `A <strong>concatenated</strong> index sorts by (col1, col2, ...) like a phone book: fast for a leading column prefix, but useless for a later column alone. Some queries constrain several dimensions at once, such as latitude AND longitude ranges. They need a <strong>space-filling curve</strong> (geohash, Z-order, Hilbert/S2) over a 1-D index, or a <strong>spatial index</strong> such as an R-tree.`,
      problem: `A 1-D sorted index can range-scan only one dimension at a time. A map rectangle becomes a stripe across the whole planet that must be filtered.`,
      why: `The leftmost-prefix rule decides which queries a composite index can serve. Put equality columns first, then the range or sort column. Some engines can <em>skip-scan</em> when the leading column has few distinct values: Oracle, MySQL 8.0.13+ and PostgreSQL 18+. That's a fallback, not a design. For real multi-dimensional ranges, a space-filling curve maps nearby points to mostly nearby keys. An aligned box becomes one key range; a misaligned box becomes a few. Points just across a cell boundary can get very different codes, so a search must include neighboring cells. R-trees index bounding boxes directly.`,
      ex: `PostGIS builds R-trees on PostgreSQL's GiST framework. Redis GEO stores each point's geohash as its score in a sorted set. Google's S2 library uses a Hilbert curve over the faces of a cube projected onto the sphere. Uber open-sourced H3, a hexagonal hierarchical grid, in 2018. Other multi-dimensional queries include (date, temperature) ranges over weather data, or RGB color ranges.`,
      section: "other-indexes",
    },
    {
      id: "full-text-fuzzy-index",
      term: "Full-text and fuzzy indexes",
      def: `These indexes support approximate matching. <strong>Inverted indexes</strong> map terms to posting lists of documents. Lucene stores its term dictionary in sorted, SSTable-like files, with an in-memory finite-state transducer (FST) as the term index. Lucene also uses <strong>Levenshtein automata</strong> to find all terms within an edit distance of a given word. Vector indexes (HNSW, IVF) extend the idea to similarity search over embeddings.`,
      problem: `Exact-key indexes can't find misspellings, synonyms, grammatical variants or "similar" items.`,
      why: `Text is analyzed into terms: tokenized, lowercased, stemmed, and expanded with synonyms. Each term maps to a sorted postings list of document ids. A query intersects or unions these lists. Because the term dictionary is sorted, an automaton can walk it to find every term within edit distance 1 or 2 of a typo, without testing each term. Lucene's index is log-structured: immutable segments merged in the background. Vector indexes similarly trade exactness for speed through approximate nearest neighbors, tuned by recall.`,
      ex: `Lucene 4.0 (2012) introduced finite-state transducers for its term index and a Levenshtein-automaton FuzzyQuery. Fuzzy matching became far faster than enumerating terms. Elasticsearch, OpenSearch and Solr build on Lucene. PostgreSQL offers GIN indexes for full-text search and <code>pg_trgm</code> for trigram similarity. pgvector added HNSW indexes in 0.5.0 (2023) alongside IVFFlat.`,
      section: "other-indexes",
    },
    {
      id: "in-memory-database",
      term: "In-memory database",
      def: `An in-memory database keeps its primary copy of the data <strong>in RAM</strong>. Durability, if any, comes from an append-only log, snapshots, battery-backed RAM or replication. Its speed mainly comes from <strong>not encoding data structures into a disk format</strong>, rather than avoiding disk reads, which the OS page cache already avoids.`,
      problem: `Disk-oriented engines pay for buffer management, page layouts and serialization even when the whole dataset fits in memory.`,
      why: `Counterintuitively, skipping disk reads isn't the main win. A disk-based engine with enough RAM serves hot pages from its buffer pool or the page cache anyway. The gains come from dropping page layouts, buffer-pool management and page latches. Single-threaded or per-partition execution often avoids most locking too. In-memory storage also makes data models practical that are awkward on disk, such as sorted sets and priority queues. Costs include the price of RAM per GB and durability that is only as good as the log and snapshot policy. Restarts take longer as the dataset grows because they reload a snapshot plus log, or load from a replica. Anti-caching evicts cold records to disk to go beyond RAM.`,
      ex: `Memcached is a cache only: losing data on restart is acceptable. Redis persists through RDB snapshots and an append-only file. With AOF on, the default <code>appendfsync everysec</code> can lose about a second of writes in a crash. VoltDB, SingleStore (formerly MemSQL), Oracle TimesTen and RAMCloud are durable in-memory databases. The book expected non-volatile memory to reshape storage engines. But Intel announced in 2022 that it was winding down Optane, so that future hasn't reached mainstream hardware.`,
      section: "other-indexes",
    },

    // --- oltp-vs-olap ---
    {
      id: "oltp-vs-olap",
      term: "OLTP vs OLAP",
      def: `<strong>OLTP</strong> (online transaction processing) handles many small, low-latency queries that read or write a few records by key. End users issue them through an application, and the data is the <em>current state</em>. <strong>OLAP</strong> (online analytic processing) runs fewer, bigger queries that scan millions to billions of records and aggregate a few columns. Analysts and BI tools issue them over a <em>history of events</em>. "Transaction" here means low-latency reads and writes, not necessarily ACID.`,
      problem: `A database tuned for small keyed transactions struggles when analysts scan years of history. The reverse is also true.`,
      why: `The bottlenecks are opposite. OLTP is bound by <strong>disk seek time</strong>: indexes find a few rows quickly. OLAP is bound by <strong>disk bandwidth</strong>. Indexes don't help when most rows must be read anyway, but reading fewer bytes per row does. So the storage engines diverge. OLTP uses row-oriented B-trees or LSM-trees. OLAP uses column-oriented, compressed storage, usually in separate systems.`,
      ex: `OLTP: a checkout reads one cart and writes one order in PostgreSQL, MySQL or DynamoDB. OLAP: "revenue per store per month for the last two years" in BigQuery, Snowflake, Redshift or ClickHouse. HTAP systems try to serve both. Examples include TiDB with TiFlash columnar replicas, SQL Server columnstore indexes and SingleStore.`,
      section: "oltp-vs-olap",
    },
    {
      id: "data-warehouse",
      term: "Data warehouse",
      def: `A data warehouse is a separate database, read-only for analysts, that holds a copy of the data from all of a company's OLTP systems, organized for analytics. Analysts can query it freely without affecting operations. Data arrives through <strong>ETL or ELT</strong> as periodic dumps or continuous change streams.`,
      problem: `Analytic queries on production OLTP databases scan huge ranges and hurt customer-facing latency. The data is also scattered across dozens of systems.`,
      why: `Separation lets each side be optimized. OLTP databases keep their latency guarantees, while the warehouse uses columnar, compressed storage tuned for scans. It also integrates data from dozens of systems into one consistent schema: web shop, point of sale, inventory and HR. Warehouses usually speak SQL because BI tools generate it, but their internals look nothing like an OLTP engine. Modern cloud warehouses separate storage, meaning columnar files in object storage, from elastic compute. <strong>ELT</strong> loads raw data and then transforms it inside the warehouse with tools like dbt. This has largely replaced transforming before loading. A small company with few systems may be fine with an ordinary SQL database, or even a spreadsheet.`,
      ex: `Examples include Teradata and Vertica. Amazon Redshift (2012) is based on ParAccel. Google BigQuery builds on Dremel, described in a 2010 paper. Snowflake's SIGMOD 2016 paper describes storage in S3 and compute in elastic "virtual warehouses". Other examples are ClickHouse, and lakehouses using Apache Iceberg, Delta Lake or Hudi tables over Parquet files.`,
      section: "oltp-vs-olap",
    },
    {
      id: "etl",
      term: "ETL (extract–transform–load)",
      def: `An ETL (extract, transform, load) pipeline pulls data out of OLTP systems, as periodic dumps or continuous change streams. It cleans and reshapes the data for analytics, then loads it into the warehouse. Cloud warehouses often use <strong>ELT</strong>: load the raw data first, then transform it inside the warehouse.`,
      problem: `Analysts need data from dozens of operational systems in one consistent schema. They also need to avoid loading those systems with analytic queries.`,
      why: `ETL decouples the warehouse's schema from each operational system's schema. Transformations clean data, conform keys and reshape it into a star schema. Batch extracts are simple but stale: yesterday's data. <strong>Change data capture</strong> (CDC) reads the database's WAL or binlog and keeps the warehouse seconds to minutes behind (Chapter 11). Pipelines break when upstream schemas change, so schema evolution matters (Chapter 4).`,
      ex: `One option is nightly batch jobs scheduled by a tool such as Airflow. Another is Debezium reading the PostgreSQL WAL or MySQL binlog into Kafka. Managed loaders such as Fivetran copy raw tables into Snowflake or BigQuery, while dbt models do the transformation in SQL.`,
      section: "oltp-vs-olap",
    },
    {
      id: "star-snowflake-schema",
      term: "Star and snowflake schema",
      def: `A <strong>star schema</strong>, used in dimensional modeling, centers on a <strong>fact table</strong> with one fine-grained row per event: a sale, page view or click. Its columns hold measures such as quantity, net price and cost, plus foreign keys to <strong>dimension tables</strong>. Dimensions describe who, what, where, when, how and why: customer, product, store, promotion and date. A <strong>snowflake schema</strong> normalizes dimensions further into sub-dimensions, such as product to brand and category.`,
      problem: `Analysts need a predictable, easy-to-query layout. Every business event should be recorded once with its who, what, where and when.`,
      why: `Queries become predictable: filter and group by dimension attributes, aggregate fact columns, and use one join per dimension. Fact tables dominate the size and are <strong>often 100+ columns wide</strong>. The book, circa 2017, cites tens of petabytes of transaction history at companies such as Apple, Walmart and eBay. Dimension tables are smaller but can be wide too. <strong>Date is usually a dimension</strong>, so queries can use calendar attributes such as public holidays or fiscal quarters. Star schemas are deliberately denormalized compared with Chapter 2's normalization advice. Analysts often prefer them to snowflakes because they are simpler.`,
      ex: `Ralph Kimball's <em>The Data Warehouse Toolkit</em> (1996) popularized dimensional modeling. A retail example is <code>fact_sales(date_key, product_sk, store_sk, promotion_sk, customer_sk, quantity, net_price, ...)</code> with <code>dim_date</code>, <code>dim_product</code>, <code>dim_store</code>, <code>dim_promotion</code> and <code>dim_customer</code>. A basket of several products becomes several fact rows.`,
      section: "oltp-vs-olap",
    },

    // --- column-storage ---
    {
      id: "column-oriented-storage",
      term: "Column-oriented storage",
      def: `Column-oriented storage keeps all the values of one column together, in its own file or region, instead of keeping all the fields of one row together. <strong>Every column file keeps the rows in the same order</strong>: position <em>k</em> of every column file together forms row <em>k</em>. A query reads and parses only the columns it uses.`,
      problem: `Row stores must read entire rows of 100+ columns from disk even when a query needs 3 columns.`,
      why: `I/O is proportional to the columns a query touches, not the row width. Reading 3 of 100 similar-width columns moves about 33x less data. Same-typed, repetitive values compress well and suit vectorized execution. This works only because the columns share row order, so <strong>you sort whole rows</strong>. Sorting one column on its own breaks the alignment. Point lookups of whole rows and single-row writes get worse because one row is spread over many files.`,
      ex: `Examples include Parquet and ORC files, Redshift, Snowflake, ClickHouse and DuckDB. Vertica comes from C-Store and BigQuery from Dremel. Cassandra and HBase "column families" (from Bigtable) are <strong>not columnar</strong>. They store all a row's columns together with its row key, so they are mostly row-oriented despite the name.`,
      section: "column-storage",
    },
    {
      id: "column-compression",
      term: "Column compression",
      def: `Column compression uses encodings that exploit repetition within a column. <strong>Dictionary encoding</strong>, the most common in practice, replaces values with small integer codes. <strong>Bitmap encoding</strong> keeps one bitmap per distinct value, with one bit per row. <strong>Run-length encoding</strong> (RLE) stores (value, count) runs. Delta, frame-of-reference and bit-packing shrink numbers. Engines combine these encodings and often add a general-purpose codec such as LZ4, Zstd or Snappy.`,
      problem: `Even when reading only the needed columns, scanning billions of values is bandwidth-bound. Columns are repetitive, so they compress far better than rows.`,
      why: `Savings depend heavily on the data. They are usually several times over raw, and reach orders of magnitude only for low-cardinality columns (few distinct values) sorted into long runs. Less data means less disk and memory bandwidth, plus more values per CPU cache line. Bitmaps also evaluate predicates directly. <code>product_sk IN (12, 40, 41)</code> becomes an OR of three bitmaps. <code>product_sk = 7 AND store_sk = 3</code> becomes an AND. This works only because all columns share row order. Bitmaps for high-cardinality columns are sparse, so they are run-length encoded too. Roaring bitmaps are a popular modern format.`,
      ex: `Parquet combines dictionary encoding with an RLE/bit-packing hybrid, and ORC is similar. ClickHouse has <code>LowCardinality</code> (dictionary) columns and codecs such as Delta, DoubleDelta and Gorilla. Apache Druid and Apache Pinot build Roaring bitmap indexes. Abadi et al. survey the techniques.`,
      section: "column-storage",
    },
    {
      id: "sort-order-in-columns",
      term: "Sort order in columns",
      def: `Sort order means a column store keeps its rows sorted by one or more chosen columns, such as date first and then product, instead of in insertion order. This is the same idea as an SSTable. You sort <strong>whole rows</strong>, never columns independently, because every column file must stay aligned.`,
      problem: `Without an order, every query scans everything, and repeated values are scattered so run-length encoding can't help.`,
      why: `Sort keys act as an index: a "last month" query reads only that month's range. Per-block min/max statistics, called <strong>zone maps</strong>, let the engine skip blocks that can't match. Sorting also helps compression. <strong>The first sort key compresses best</strong>, forming long runs that RLE shrinks to almost nothing even over billions of rows. The second compresses less, and later columns look essentially random. Choose sort keys from common query filters. Data is replicated anyway, so C-Store/Vertica stored each replica in a different sort order, called a projection. Each query could then use the best one.`,
      ex: `Vertica uses projections. Redshift has sort keys with min/max metadata per 1 MB block. ClickHouse's ORDER BY key has a sparse index entry per 8,192-row granule. Snowflake prunes micro-partitions by their min/max metadata. Parquet row-group statistics let readers skip whole row groups.`,
      section: "column-storage",
    },
    {
      id: "vectorized-processing",
      term: "Vectorized processing",
      def: `Vectorized processing runs query operators over <strong>batches of column values</strong>, often around a thousand, that fit in the CPU cache. Tight loops avoid a function call per row. They often use SIMD instructions (one CPU instruction applied to many values at once) and sometimes work directly on compressed data.`,
      problem: `Columnar layouts cut disk I/O. Then per-row CPU overhead, including function calls, branch mispredictions and cache misses, becomes the bottleneck when scanning billions of rows.`,
      why: `Analytic engines become bound by CPU and memory bandwidth, not disk. Cache-sized chunks stay in L1/L2, and per-row interpretation overhead disappears. The compiler can use SIMD, while compressed data fits more values per cache line. Bitwise AND/OR over bitmaps can run directly on compressed chunks. The main alternative is compiling each query into machine code, as in HyPer and Spark's whole-stage code generation.`,
      ex: `MonetDB/X100 (CIDR 2005) introduced the model, later commercialized as Vectorwise. DuckDB, ClickHouse and Snowflake execute vectorized. Meta's Velox is a vectorized execution library. Apache Arrow standardizes the in-memory columnar format these batches use.`,
      section: "column-storage",
    },

    // --- column-writes-and-cubes ---
    {
      id: "column-store-writes",
      term: "Write buffering in column stores",
      def: `Column stores send writes to an often row-oriented <strong>in-memory store</strong>, then periodically <strong>merge them in bulk</strong> into new compressed, sorted column files, LSM-style. Queries read both stores and combine the results, so new data is visible right away.`,
      problem: `Compressed, sorted column files can't be updated in place. Inserting one row in the middle would mean rewriting every column file consistently.`,
      why: `This is the LSM idea applied to analytics. Writes are cheap and visible to the next query, while reads stay fast as long as merges keep up. Single-row inserts are the anti-pattern because each one creates a small file or part that must be merged. Insert thousands of rows at a time, or use the engine's buffered or asynchronous inserts.`,
      ex: `Vertica's classic design had an in-memory write-optimized store (WOS) and an on-disk read-optimized store (ROS). A Tuple Mover merged them; later versions load straight into ROS. Each ClickHouse INSERT creates an immutable part that background merges combine. Tiny frequent inserts end in a "too many parts" error. Iceberg and Delta Lake handle row-level changes in two ways. They can rewrite Parquet files (copy-on-write), or write delete files that readers merge (merge-on-read), followed by compaction.`,
      section: "column-writes-and-cubes",
    },
    {
      id: "materialized-view-data-cube",
      term: "Materialized view / data cube",
      def: `A <strong>materialized view</strong> stores a query's result on disk as a denormalized copy, which must be refreshed or maintained when the base data changes. A <em>virtual</em> view is just a saved query, expanded at read time. A <strong>data cube</strong> (OLAP cube) is a materialized grid of aggregates grouped by several dimensions. For example, date x product might hold SUM(net_price) in each cell, with totals along each row and column. Real cubes often have five or more dimensions.`,
      problem: `Dashboards repeatedly run the same expensive aggregations over raw data.`,
      why: `Precomputed answers turn scans into lookups. The costs are write work, storage and staleness, so they suit read-heavy warehouses better than OLTP databases. The limits are concrete. A cube can't answer questions about attributes that aren't dimensions. "What share of sales comes from items over $100?" is impossible if price isn't a dimension. Only <strong>decomposable aggregates</strong> roll up: SUM, COUNT, MIN and MAX. Store SUM and COUNT to get AVG. Medians and exact distinct counts don't roll up; sketches such as HyperLogLog approximate them. A d-dimensional cube has 2^d group-by combinations. So keep the raw facts and precompute only the hot paths.`,
      ex: `Gray et al.'s data cube operator (1996) became SQL's <code>GROUP BY CUBE</code> and <code>ROLLUP</code>. PostgreSQL 9.3 added <code>CREATE MATERIALIZED VIEW</code> with explicit <code>REFRESH</code>, which recomputes the whole view. <code>CONCURRENTLY</code> arrived in 9.4. ClickHouse materialized views act as insert triggers feeding aggregating tables. Apache Druid rolls up rows at ingestion. Apache Kylin (from eBay) precomputes cubes on Hadoop. Streaming systems such as Materialize and RisingWave maintain views incrementally (Chapters 11–12).`,
      section: "column-writes-and-cubes",
    },
  ],

  // ------------------------------------------------------------------
  // CHEATSHEET
  // ------------------------------------------------------------------
  cheatsheet: [
    {
      title: "LSM-tree vs B-tree",
      type: "table",
      headers: ["", "B-tree", "LSM-tree"],
      rows: [
        [`<span style="overflow-wrap:normal;word-break:normal">Writes</span>`, "Find the leaf page and modify it in place, then write it back later. The write-ahead log (WAL) record comes first", "Append to the WAL and insert into the memtable. Flush full memtables sequentially as SSTables"],
        [`<span style="overflow-wrap:normal;word-break:normal">Reads touch</span>`, "One root-to-leaf path of 3–4 pages. Cached upper levels leave 1–2 disk reads", "Memtable, every L0 file covering the key, and up to one file per deeper level when leveled. Bloom filters skip most files"],
        [`<span style="overflow-wrap:normal;word-break:normal">Range scans</span>`, "Descend once, then walk the linked leaves", "Merge one iterator per overlapping sorted run. Bloom filters don't help"],
        [`<span style="overflow-wrap:normal;word-break:normal">Each key stored</span>`, "Exactly once, so range locks attach easily", "Possibly in several files until compaction"],
        [`<span style="overflow-wrap:normal;word-break:normal">Write amplification</span>`, "WAL plus a whole-page rewrite (4–16 KB) per change. Splits and doublewrite add more", "Data is rewritten at each compaction. Leveled is high, often 10x+; tiered is lower"],
        [`<span style="overflow-wrap:normal;word-break:normal">Space amplification</span>`, "Fragmentation leaves pages ~50–94% full", "Leveled ≈ 1.1x in steady state. Size-tiered is often 2x or more in the worst case. Tombstones remain until compaction"],
        [`<span style="overflow-wrap:normal;word-break:normal">Compression</span>`, "InnoDB and WiredTiger support page compression, but fixed pages limit it", "Immutable blocks compress well, with no half-empty pages"],
        [`<span style="overflow-wrap:normal;word-break:normal">Latency predictability</span>`, "Steady, because costs are paid inline on each write", "Compaction competes for disk bandwidth, causing p99 spikes. Falling behind causes write stalls"],
        [`<span style="overflow-wrap:normal;word-break:normal">Concurrency</span>`, "Pages need latches. Splits need careful protocols such as B-link trees", "Immutable files need no read locks. The memtable is a concurrent skip list"],
        [`<span style="overflow-wrap:normal;word-break:normal">Crash safety</span>`, "WAL plus redo using log sequence numbers (LSNs). Full page images or doublewrite handle torn pages", "The WAL rebuilds the memtable. Immutable SSTables can't be half-modified"],
        [`<span style="overflow-wrap:normal;word-break:normal">Examples</span>`, "PostgreSQL, MySQL InnoDB, SQL Server, Oracle, SQLite, MongoDB WiredTiger, LMDB (copy-on-write)", "RocksDB, LevelDB, Cassandra, ScyllaDB, HBase, Pebble (CockroachDB), Lucene segments"],
      ],
      note: "Folk wisdom says LSM for writes and B-tree for reads. Benchmark your own workload: value size, cache size and settings change the answer.",
    },
    {
      title: "Read, write and space amplification",
      type: "table",
      headers: ["", "Definition", "B-tree", "Leveled LSM", "Size-tiered LSM", "Hash log (Bitcask)"],
      rows: [
        [`<span style="overflow-wrap:normal;word-break:normal">Write amp</span>`, "Disk bytes written per byte the app wrote", "WAL plus a full page per change. Worst case ≈ page / row size (16 KB / 100 B ≈ 164x)", "Up to ≈ the size ratio (~10) per level. A total of 10–30x is commonly reported", "Lower: about once per tier", "Low: one append, plus merges that copy live values"],
        [`<span style="overflow-wrap:normal;word-break:normal">Read amp</span>`, "Disk reads per query", "One path, costing 1–2 reads with cached upper levels", "L0 files plus at most one per level. With Bloom filters, ≈ 1 read per point lookup", "Several overlapping runs per tier", "1 read per lookup. No range scans"],
        [`<span style="overflow-wrap:normal;word-break:normal">Space amp</span>`, "Disk bytes per byte of live data", "Fragmentation leaves pages ~50–94% full", "≈ 1.1x in steady state", "Often 2x+ in the worst case. Big merges need free space", "Grows with garbage until the next merge"],
        [`<span style="overflow-wrap:normal;word-break:normal">RAM needs</span>`, "What must stay in memory", "Hot pages, with upper levels cached", "Memtable, Bloom filters, index blocks", "Memtable, Bloom filters, index blocks", "Every key (the keydir)"],
      ],
      note: "RUM conjecture (Athanassoulis et al., 2016): an access method can optimize at most two of read, update and memory/space overhead.",
    },
    {
      title: "LSM write path and read path",
      type: "list",
      items: [
        "<strong>Write</strong>: append to the WAL, with fsync per policy and often group commit. Insert into the memtable. When full (RocksDB default 64 MB), freeze it and flush an L0 SSTable with its block index and Bloom filter. Drop that WAL segment. Compaction merges L0 into L1, L1 into L2, and so on.",
        "<strong>Point read</strong>: check the memtable, then frozen memtables, then L0 files newest to oldest. Check every L0 file whose key range covers the key, then at most one file per deeper level. Use the Bloom filter before each file read. The first version found wins. A tombstone ends the search with \"not found\".",
        "<strong>Range scan</strong>: create one iterator per sorted run: the memtable, each overlapping L0 file, and one per level. Merge them k-way. The newest version wins, and tombstones hide keys. Per-file min/max keys skip files; Bloom filters don't apply.",
        "<strong>Delete</strong> = write a tombstone. Space comes back only when compaction merges the tombstone with everything it shadows. This happens at the bottom level, and after <code>gc_grace_seconds</code> in Cassandra.",
        "<strong>Cassandra caveat</strong>: a row's cells can be spread across SSTables. Reads merge cells by timestamp from every SSTable that may hold the partition, instead of stopping at the first hit.",
      ],
    },
    {
      title: "Compaction strategies",
      type: "table",
      headers: ["", "Size-tiered", "Leveled", "Time-window"],
      rows: [
        [`<span style="overflow-wrap:normal;word-break:normal">How it merges</span>`, "Merge several SSTables of similar size into one bigger file", "Each level from L1+ is one sorted run of small non-overlapping files, with ~10x growth per level. Merge one file into overlapping files at the next level", "Use size-tiered compaction inside the current time window. Compact a closed window into one file and leave it alone"],
        [`<span style="overflow-wrap:normal;word-break:normal">Write amp</span>`, "Low", "High: up to ≈ 10x per level (10–30x total reported)", "Very low"],
        [`<span style="overflow-wrap:normal;word-break:normal">Read amp</span>`, "Higher: several overlapping runs per tier", "Low: L0 files + at most one file per level", "Low for time-bounded queries"],
        [`<span style="overflow-wrap:normal;word-break:normal">Space amp</span>`, "High: often 2x+ in the worst case. A big merge needs free space ≈ its inputs", "Low: ≈ 1.1x", "Low: expired windows dropped whole"],
        [`<span style="overflow-wrap:normal;word-break:normal">Best for</span>`, "Write-heavy, insert-mostly data", "Read-heavy, update-heavy, space-sensitive data", "Append-only time series with TTLs"],
        [`<span style="overflow-wrap:normal;word-break:normal">Used by</span>`, "HBase. Cassandra SizeTieredCompactionStrategy (STCS, long the default). RocksDB universal", "LevelDB, RocksDB (default), Cassandra LeveledCompactionStrategy (LCS)", "Cassandra TimeWindowCompactionStrategy (TWCS)"],
      ],
      note: "Cassandra 5.0 added the Unified Compaction Strategy, which can be tuned to behave like tiered or leveled.",
    },
    {
      title: "Bloom filter math",
      type: "note",
      body: `<p><span class="formula">false-positive rate p ≈ (1 − e^(−kn/m))^k</span></p>
<p><span class="formula">best k = (m/n) · ln 2</span></p>
<p><span class="formula">bits per key m/n = −ln p / (ln 2)² ≈ 1.44 · log₂(1/p)</span></p>
<ul>
<li>p = 10% → ≈ 4.8 bits/key, k = 3. For p = 1%, use ≈ 9.6 bits/key and k = 7. For p = 0.1%, use ≈ 14.4 bits/key and k = 10.</li>
<li>Rule of thumb: <strong>10 bits/key, k = 7 ≈ 0.8–1%</strong>. Each extra ~4.8 bits per key cuts the rate 10x.</li>
<li>1 billion keys at 1% ≈ 9.6 Gbit ≈ <strong>1.2 GB</strong> of RAM.</li>
<li>With the same memory, the wrong k hurts. At 4.8 bits/key, k = 3 gives ≈ 10%, while k = 7 gives ≈ 16%.</li>
<li>There are no false negatives. Standard filters don't support deletions; counting Bloom or cuckoo filters can delete at extra cost. Bloom filters of any kind don't help range scans.</li>
</ul>`,
    },
    {
      title: "Crash safety in one line each",
      type: "note",
      body: `<ul>
<li><strong>B-tree</strong>: the WAL is replayed (redone) from the last checkpoint, and log sequence numbers (LSNs) let redo skip changes a page already has. Full page images or a doublewrite buffer handle torn pages.</li>
<li><strong>LSM-tree</strong>: the WAL rebuilds the memtable. Immutable SSTables can't be half-modified.</li>
<li><strong>Copy-on-write B-tree</strong> (LMDB): write new pages elsewhere, then atomically swap the root pointer. No redo is needed.</li>
<li><strong>Bitcask</strong>: per-record CRCs reject torn records. Hint files speed up rebuilding the in-memory keydir.</li>
<li>All of them assume fsync really means "on stable storage" (PostgreSQL fsyncgate, 2018).</li>
</ul>`,
    },
    {
      title: "Index types",
      type: "table",
      headers: ["Index", "Good for", "Bad for", "Example"],
      rows: [
        [`<span style="overflow-wrap:normal;word-break:normal">Hash (in-memory keydir)</span>`, "Exact-key lookups in one read", "Range scans, ORDER BY and prefix matches. More keys than fit in RAM", "Bitcask, Redis dictionary, PostgreSQL hash index"],
        [`<span style="overflow-wrap:normal;word-break:normal">SSTable / LSM-tree</span>`, "High write throughput, ranges, compression", "Reads may touch several files. Compaction needs tuning", "RocksDB, Cassandra, HBase"],
        [`<span style="overflow-wrap:normal;word-break:normal">B-tree / B+tree</span>`, "Point, range, prefix and ORDER BY queries with predictable latency", "Write amplification from page rewrites. Random-key inserts", "PostgreSQL nbtree, InnoDB, SQLite"],
        [`<span style="overflow-wrap:normal;word-break:normal">Heap + secondary indexes</span>`, "Many indexes sharing one copy of each row", "Each hit needs an extra heap read. Moved rows touch every index", "PostgreSQL, SQL Server heaps"],
        [`<span style="overflow-wrap:normal;word-break:normal">Clustered</span>`, "Primary-key (PK) lookups and ranges, with the row in the leaf", "Secondary lookups take two descents. A wide PK bloats every index", "InnoDB, SQL Server clustered index"],
        [`<span style="overflow-wrap:normal;word-break:normal">Covering (INCLUDE)</span>`, "Hot queries answered from the index alone", "Extra storage and write work", "PostgreSQL 11+ INCLUDE, SQL Server included columns"],
        [`<span style="overflow-wrap:normal;word-break:normal">Concatenated (composite)</span>`, "Queries using the leftmost prefix: equality columns, then a range or sort", "A query on a later column alone, unless the engine can skip-scan", "INDEX (last_name, first_name)"],
        [`<span style="overflow-wrap:normal;word-break:normal">Spatial / multi-dimensional</span>`, "Several ranges at once: map boxes and nearest neighbors", "Plain 1-D ordering (one sort key)","PostGIS R-tree (GiST). Geohash, S2 or H3 cells in a B-tree. Redis GEO"],
        [`<span style="overflow-wrap:normal;word-break:normal">Full-text (inverted)</span>`, "Map terms to postings lists. Support stemming, synonyms and fuzzy matching", "Frequent single-document updates cause segment churn", "Lucene / Elasticsearch, PostgreSQL GIN"],
        [`<span style="overflow-wrap:normal;word-break:normal">Vector (approximate nearest neighbor)</span>`, "Similarity search over embeddings", "Queries needing exact answers. Uses lots of memory", "pgvector HNSW / IVFFlat"],
        [`<span style="overflow-wrap:normal;word-break:normal">Bitmap (analytics)</span>`, "Columns with few distinct values. AND/OR predicates", "Frequently updated OLTP data", "Druid and Pinot (Roaring), Oracle bitmap indexes"],
      ],
    },
    {
      title: "Index rules of thumb",
      type: "list",
      items: [
        "Every index taxes every write that touches its columns. Index for real query patterns and drop unused ones, but keep those that enforce uniqueness.",
        "Composite indexes follow the <strong>leftmost-prefix rule</strong>: put equality columns first, then the range or sort column. A range on the first column stops the second from narrowing the scan.",
        "A <strong>covering index</strong> (INCLUDE) avoids the extra hop to the row. In InnoDB, every secondary index already carries the primary key.",
        "Columns with few distinct values, such as booleans or status, rarely help a B-tree because the planner prefers a sequential scan. They are ideal for bitmaps in a column store.",
        "Two independent ranges, as in geo queries, need a space-filling curve or an R-tree. With a space-filling curve, search neighboring cells too.",
        "An LSM range scan merges every overlapping sorted run. <strong>Bloom filters only help point lookups</strong>.",
        "Random primary keys (UUIDv4) scatter B-tree inserts. Prefer sequential or time-ordered ids (UUIDv7, ULID). Store UUIDs as 16 bytes, not 36-character strings.",
      ],
    },
    {
      title: "OLTP vs OLAP",
      type: "table",
      headers: ["", "OLTP", "OLAP"],
      rows: [
        [`<span style="overflow-wrap:normal;word-break:normal">Main read pattern</span>`, "Few records per query, fetched by key via an index", "Aggregates over millions to billions of rows, few columns"],
        [`<span style="overflow-wrap:normal;word-break:normal">Main write pattern</span>`, "Random-access, low-latency writes from user input", "Bulk loads (ETL/ELT) or event streams"],
        [`<span style="overflow-wrap:normal;word-break:normal">Used by</span>`, "End users through an application", "Analysts, BI dashboards, data scientists"],
        [`<span style="overflow-wrap:normal;word-break:normal">What data represents</span>`, "Latest state (current point in time)", "History of events over time"],
        [`<span style="overflow-wrap:normal;word-break:normal">Dataset size</span>`, "GB to TB", "TB to PB"],
        [`<span style="overflow-wrap:normal;word-break:normal">Bottleneck</span>`, "Disk seek time (random reads per query)", "Disk and memory bandwidth (bytes scanned)"],
        [`<span style="overflow-wrap:normal;word-break:normal">Storage layout</span>`, "Row-oriented (B-tree or LSM-tree)", "Column-oriented, compressed, sorted"],
        [`<span style="overflow-wrap:normal;word-break:normal">Schema</span>`, "Normalized (Chapter 2)", "Star or snowflake: fact table + dimensions"],
        [`<span style="overflow-wrap:normal;word-break:normal">Examples</span>`, "PostgreSQL, MySQL, Oracle, DynamoDB, Cassandra", "BigQuery, Snowflake, Redshift, ClickHouse, DuckDB"],
      ],
    },
    {
      title: "Row-oriented vs column-oriented",
      type: "list",
      items: [
        "<strong>Row-oriented</strong>: all fields of one record are stored together. Great for \"load this user and all their fields\". <strong>Point lookups of whole rows favor row stores</strong>.",
        "<strong>Column-oriented</strong>: all values of one field are stored together. Every column file uses the same row order. Great for \"SUM(revenue) over 100 billion rows\".",
        "A column store reads only the columns the query uses: 3 of 100 columns ≈ 33x less I/O.",
        "Compression is often several times over raw, and much more for sorted columns with few distinct values. Dictionary encoding is the most common technique.",
        "<strong>The first sort key compresses best</strong> because it forms long runs for run-length encoding (RLE). Later sort keys help less. Sort whole rows, never one column alone.",
        "<strong>Bitmap AND/OR evaluates WHERE clauses</strong> directly on compressed data, because the columns share row order.",
        "Writes are buffered and merged in bulk, as with Vertica WOS/ROS, ClickHouse parts and lakehouse delete files. Batch your inserts.",
        "<strong>Cassandra/HBase column families are NOT column-oriented storage</strong>: a row's columns are stored together with its key.",
      ],
    },
    {
      title: "Column encodings",
      type: "table",
      headers: ["Encoding", "How it works", "Works best on", "Where you see it"],
      rows: [
        [`<span style="overflow-wrap:normal;word-break:normal">Dictionary</span>`, "Replace each value with a small integer code into a per-column or per-chunk dictionary", "Strings with a modest number of distinct values (country, status)", "Parquet, ORC, ClickHouse LowCardinality"],
        [`<span style="overflow-wrap:normal;word-break:normal">Bitmap</span>`, "One bitmap per distinct value, one bit per row", "Columns with few distinct values. Evaluate WHERE with bitwise AND/OR", "Druid and Pinot (Roaring), Oracle bitmap indexes"],
        [`<span style="overflow-wrap:normal;word-break:normal">Run-length (RLE)</span>`, "Store (value, run length) pairs", "Sorted columns; sparse bitmaps", "Vertica, Parquet's RLE/bit-packing hybrid"],
        [`<span style="overflow-wrap:normal;word-break:normal">Delta / frame-of-reference</span>`, "Store differences from the previous value or from a base", "Timestamps, ids, sorted numbers", "ClickHouse Delta/DoubleDelta, Parquet DELTA_BINARY_PACKED"],
        [`<span style="overflow-wrap:normal;word-break:normal">Bit-packing</span>`, "Use only as many bits as the value range needs", "Small integers, e.g. dictionary codes", "Parquet, ORC"],
        [`<span style="overflow-wrap:normal;word-break:normal">General-purpose codec</span>`, "LZ4, Zstd or Snappy applied on top of the above", "Everything", "Parquet, ORC, ClickHouse"],
      ],
      note: "Ratios depend on the data. Compression is usually several times over raw. Orders of magnitude are possible only for sorted columns with few distinct values.",
    },
    {
      title: "Precomputing aggregates",
      type: "table",
      headers: [`<span style="overflow-wrap:normal;word-break:normal">Technique</span>`, "What is stored", "Freshness", "Flexibility"],
      rows: [
        [`<span style="overflow-wrap:normal;word-break:normal">Virtual view</span>`, "Only the query text, expanded at read time", "Always current", "Any query, but no speed-up"],
        [`<span style="overflow-wrap:normal;word-break:normal">Materialized view</span>`, "The query's result on disk", "Refreshed (PostgreSQL REFRESH) or maintained incrementally", "Only that query's shape"],
        [`<span style="overflow-wrap:normal;word-break:normal">Data cube</span>`, "Aggregates for every combination of chosen dimensions (2^d group-bys)", "Rebuilt or incrementally updated", "Only those dimensions and decomposable aggregates"],
        [`<span style="overflow-wrap:normal;word-break:normal">Ingest-time rollup</span>`, "Pre-aggregated rows by truncated time + dimensions", "Real time", "Raw detail is gone (e.g. Druid rollup)"],
      ],
      note: "Rolling up means combining per-cell results into bigger totals. SUM, COUNT, MIN and MAX roll up, and AVG = SUM / COUNT. Median, percentiles and exact COUNT DISTINCT don't roll up; use sketches such as HyperLogLog and t-digest.",
    },
    {
      title: "Choosing a storage engine",
      type: "list",
      items: [
        "<strong>Transactional OLTP, mostly point reads and short ranges, predictable p99</strong> → B-tree (PostgreSQL, InnoDB).",
        "<strong>Sustained heavy writes, large datasets, compression or SSD endurance matters</strong> → LSM (RocksDB, Cassandra, ScyllaDB). Choose leveled for read-heavy or space-sensitive data, tiered for write-heavy data, and time-window for TTL'd time series.",
        "<strong>Large values (KB and up) in an LSM</strong> → key-value separation (RocksDB BlobDB, TiKV Titan, Badger).",
        "<strong>Exact-key lookups, keys fit in RAM</strong> → hash log (Bitcask) or an in-memory store (Redis).",
        "<strong>Analytics: many rows, few columns</strong> → column store (warehouse, ClickHouse, DuckDB, Parquet on object storage).",
        "<strong>Analytics on fresh operational data</strong> → CDC into a warehouse, or HTAP (TiDB + TiFlash, SQL Server columnstore).",
        "Always benchmark with your own data, value sizes, cache sizes and concurrency.",
      ],
    },
    {
      title: "Numbers to remember",
      type: "list",
      items: [
        "An HDD random write costs a seek plus rotation, taking several ms (~100–200/s per disk). Sequential writes reach 100+ MB/s.",
        "Scanning a 50 GB log at ~500 MB/s ≈ 100 s per read: why logs need indexes.",
        "Page sizes: 4 KB (SQLite default, the traditional size), 8 KB (PostgreSQL, SQL Server), 16 KB (InnoDB default).",
        "B-trees have a branching factor in the hundreds and depth 3–4. With b = 500 children per page, four levels of 4 KB pages address 256 TB.",
        "B-tree pages are ≈ 69% full on average under random inserts. InnoDB reaches ≈ 15/16 for sequential inserts, and 1/2 to 15/16 for random inserts. PostgreSQL B-tree fillfactor is 90%.",
        "A Bloom filter needs ≈ 9.6 bits/key and k ≈ 7 for 1%. 1 billion keys ≈ 1.2 GB.",
        "Leveled compaction grows ≈ 10x in size per level. A total write amplification of 10–30x is commonly reported.",
        "RocksDB defaults: 64 MB memtable. L0 compaction starts at 4 files, slows writes at 20, and stops writes at 36.",
        "Cassandra: <code>gc_grace_seconds</code> = 864,000 (10 days). Tombstones warn at 1,000 and abort at 100,000 per query. The commit log fsyncs every 10 s in the default periodic mode.",
        "Elasticsearch refreshes every 1 s by default, enabling near real-time search.",
        "Redis AOF with <code>appendfsync everysec</code> (the default): up to ~1 s of writes lost in a crash.",
        "ClickHouse sparse index: one entry per 8,192-row granule.",
        "Columnar I/O: 3 of 100 columns ≈ 33x less data read.",
      ],
    },
    {
      title: "Myths to unlearn",
      type: "list",
      items: [
        "<strong>LSM-trees always write less than B-trees</strong>: leveled compaction can rewrite data 10–30 times; it depends on the workload.",
        "<strong>B-trees can't compress</strong>: InnoDB has page compression. WiredTiger compresses blocks with snappy by default, and index keys with prefix compression. LSMs just compress better.",
        "<strong>Bloom filters speed up range scans</strong>: they only help point lookups.",
        "<strong>Bloom filters can give false negatives</strong>: never; only false positives.",
        "<strong>DELETE frees space immediately</strong>: in an LSM it writes a tombstone that lives until compaction (and gc_grace).",
        "<strong>Cassandra and HBase are column-oriented</strong>: their column families are stored row by row.",
        "<strong>In-memory databases are fast because RAM is faster than disk</strong>: mostly they skip disk-format encoding and buffer management.",
        "<strong>In-memory means not durable</strong>: logs, snapshots and replication make them durable.",
        "<strong>PostgreSQL updates rows in place</strong>: its MVCC writes a new row version for every UPDATE (HOT updates avoid touching indexes).",
        "<strong>InnoDB secondary indexes point to row locations</strong>: they store the primary key.",
        "<strong>MongoDB uses an LSM engine</strong>: its WiredTiger engine stores collections and indexes as B-trees.",
        "<strong>A data cube can replace the raw data</strong>: it can't answer questions about non-dimension attributes.",
      ],
    },
  ],

  // ------------------------------------------------------------------
  // INTERVIEW (grouped by section order)
  // ------------------------------------------------------------------
  interview: [
    // --- log-and-hash-index ---
    {
      id: "q-why-not-index-everything",
      q: "If indexes make reads faster, why not index every column?",
      diff: "easy",
      section: "log-and-hash-index",
      a: `<p><strong>An index is derived data, and every write has to keep it up to date.</strong> It speeds up the reads that use it and taxes every write that touches its columns.</p>
<ul>
<li><strong>Write cost</strong>: every insert and delete updates every index, and so does every update that changes an indexed column. In PostgreSQL it's worse. An update that can't use HOT (heap-only tuple) puts the new row version in a new location, so it adds an entry to <em>every</em> index on the table. Each index change also goes through the write-ahead log (WAL).</li>
<li><strong>Resources</strong>: indexes take up disk space and compete with frequently used table pages for room in the buffer pool. Busy index pages can also become a point of contention. More indexes mean bigger backups, more replication traffic and more plans for the optimizer to consider.</li>
<li><strong>Many indexes don't even help</strong>: take a low-selectivity column such as a boolean or a status with three values. A filter on it matches a large share of the table, so reading through the index costs a random read per row. That is slower than a sequential scan, so the planner ignores the index. In a column store, by contrast, columns with few distinct values are what bitmap encoding handles best.</li>
</ul>
<p><strong>Index for real queries.</strong> Find slow queries in the slow-query log or <code>pg_stat_statements</code>, then read their <code>EXPLAIN</code> plans. Build composite indexes that match WHERE and ORDER BY. Add covering columns with INCLUDE for the busiest queries.</p>
<p>Periodically check for unused indexes, for example <code>idx_scan = 0</code> in PostgreSQL's <code>pg_stat_user_indexes</code>. Check replicas before dropping anything: each server tracks its own usage. Keep indexes that enforce uniqueness, even if nothing scans them.</p>`,
      followups: [
        "When will the planner ignore an index you created?",
        "How would you find and safely remove unused indexes?",
      ],
      pitfalls: [
        "Counting only the disk space an index uses",
        "Counting inserts but overlooking the work updates and deletes do to maintain indexes",
      ],
    },
    {
      id: "q-hash-vs-btree-index",
      q: "When would you use a hash index instead of a B-tree?",
      diff: "easy",
      section: "log-and-hash-index",
      a: `<p>A <strong>hash index</strong> finds an exact key in O(1) expected time, but it throws away ordering. A <strong>B-tree</strong> keeps keys sorted and takes O(log n) page reads. In practice that's 1–2 disk reads because the upper levels are cached. So the difference in lookup cost rarely matters. Ordering does.</p>
<ul>
<li>A hash index can't serve range queries like <code>created_at &gt; ?</code>, ORDER BY, prefix matches like <code>LIKE 'abc%'</code>, or MIN/MAX. Hashing scatters neighboring keys, so a range becomes one lookup per possible key. Growing an on-disk hash table means rehashing. Bitcask-style designs need every key in RAM.</li>
<li>A B-tree handles exact matches, ranges, prefixes and sorting with predictable latency. That's why it's the default index almost everywhere.</li>
</ul>
<p><strong>When hash wins</strong>: lookups by key alone, with keys that fit in memory. Examples include Bitcask, Redis's main dictionary and MySQL's MEMORY engine. Hash joins also build temporary hash tables in memory while a query runs.</p>
<p>PostgreSQL hash indexes have been crash-safe since version 10 (2017). They store only a 4-byte hash code and can be smaller than a B-tree for long keys like URLs. They still only serve exact matches.</p>
<p>To keep the log's cheap writes <em>and</em> get ordering, sort the segments: that is the SSTable and LSM-tree idea.</p>`,
      followups: [
        "Why can't a hash index answer WHERE created_at > ?",
        "What does an SSTable give you that a Bitcask segment doesn't?",
      ],
      pitfalls: [
        "Assuming O(1) beats O(log n) in practice. What matters is disk reads, and both take about one.",
        "Forgetting that a hash index can't serve ORDER BY or ranges",
      ],
    },

    {
      id: "q-design-log-kv",
      q: "Start simple: design a durable key-value store for video view counters. It needs tens of thousands of increments per second, a few million distinct keys, and reads by key only.",
      diff: "medium",
      section: "log-and-hash-index",
      a: `<p>Start from the access pattern: a very high write rate, keys that fit in RAM, and point reads only. That is exactly what <strong>an append-only log with an in-memory hash index</strong> handles best. This is Bitcask's design.</p>
<ul>
<li><strong>Data files</strong>: each write appends a record to the active segment file. A record includes the key, value, length prefix and a checksum called a CRC. Nothing gets overwritten, so writes stay sequential even when the keys are random.</li>
<li><strong>Index</strong>: a hash map in RAM records the file, offset and size of the newest record for each key. A read takes one hash lookup and at most one disk read, often none thanks to the page cache. For an increment, look up the current value and append the new one. One writer thread handles increments in order, so races can't lose any.</li>
<li><strong>Space</strong>: close the active segment when it reaches its size limit. Merge closed segments in the background, keeping only the newest record for each key. Switch readers to the new file before deleting the old ones. A delete appends a tombstone, a record that marks a key as deleted.</li>
<li><strong>Durability</strong>: say what an acknowledged increment survives. An fsync per write is safe but slow. Group commit or an fsync every few milliseconds trades a small window of possible data loss for throughput. That's often acceptable for view counts.</li>
<li><strong>Restart</strong>: a crash wipes the map. Rebuild it by scanning every segment, or save time with <strong>hint files</strong>. The merge writes these files with the keys and offsets for each merged file. Drop a torn final record when it fails its CRC check. It was never acknowledged.</li>
</ul>
<p><strong>Back of the envelope</strong>: 50,000 increments/s × ~50 bytes ≈ 2.5 MB/s of appends, an easy rate for sequential I/O. A few million keys × ~50 bytes gives a few hundred MB of live data. The map fits easily in memory, and merges stop old data from piling up.</p>
<p><strong>Limits</strong>: every key must fit in RAM, and the store can't answer range queries. For "top 100 videos this week", use a sorted index or a separate aggregation job. If the keys outgrow memory or you need ranges, sort the segments into SSTables and use an LSM-tree.</p>`,
      followups: [
        "How do hint files speed up a restart compared with scanning every segment?",
        "What would you change to support 'top videos by views'?",
        "How can you avoid an fsync per increment? What could you lose?",
      ],
      pitfalls: [
        "Overwriting values in place, which means random writes and can leave torn records",
        "Leaving out how to reclaim space or rebuild the index after a restart",
        "Proposing an on-disk hash table without addressing its random I/O and resizing cost",
      ],
    },
    // --- sstables-and-lsm-trees ---
    {
      id: "q06",
      q: "Walk me through what happens when I insert a row into a Cassandra-style LSM database.",
      diff: "hard",
      section: "sstables-and-lsm-trees",
      a: `<p>Each replica logs the write and adds it to a sorted structure in memory. The client sends the write to a <strong>coordinator</strong>, which forwards it to every replica of the partition. The coordinator waits for as many acknowledgments as the consistency level requires (Chapter 5). Here's what each replica does:</p>
<ol>
<li><strong>Append to the commit log</strong> (Cassandra's write-ahead log, or WAL). It's a sequential append, with no page read and no in-place update.</li>
<li><strong>Insert into the memtable</strong>, a sorted in-memory structure for each table. It orders data by partition key and clustering columns. Cassandra uses a concurrent skip list and added trie-based memtables in 5.0.</li>
<li><strong>Acknowledge.</strong> In the default <code>commitlog_sync: periodic</code> mode, Cassandra fsyncs the commit log every 10 seconds. The replica acknowledges <em>before</em> that sync. If a node loses power, it can lose its last few seconds of writes, so durability depends on the other replicas. In <code>batch</code> or <code>group</code> mode, the replica calls fsync before it acknowledges, which adds latency.</li>
<li><strong>Flush.</strong> When the memtable uses too much memory or the commit log grows too large, Cassandra writes the memtable out sequentially. The result is an immutable <strong>SSTable</strong>. It includes a data file, a partition index, a Bloom filter, compression metadata and stats like minimum and maximum timestamps. Cassandra recycles commit-log segments once all their data has been flushed.</li>
<li><strong>Compact.</strong> Cassandra later merges SSTables using the table's strategy: size-tiered, leveled, time-window, or unified in 5.0. It keeps the newest version of each cell. It drops tombstones only when they're older than <code>gc_grace_seconds</code> and no other SSTable holds older data they hide.</li>
</ol>
<p><strong>Reads</strong> work differently here than in a pure key-value LSM such as RocksDB. A row's cells can be spread across SSTables written at different times. A read does <em>not</em> stop at the first SSTable that has the row.</p>
<p>Cassandra merges cells from the memtable and every SSTable that might contain the partition. Bloom filters and per-file metadata rule out the rest. The latest timestamp wins for each cell, and tombstones hide older cells.</p>
<p>Writes are cheap because Cassandra reads or overwrites nothing. When compaction falls behind, a partition can span many files. Reads slow down because they have more files to check. That's read amplification.</p>`,
      followups: [
        "What does the read path look like, and how do Bloom filters and compaction change it?",
        "What are the durability settings for the commit log?",
      ],
      pitfalls: [
        "Claiming the replica fsyncs every write before it acknowledges by default",
        "Stopping the read at the first SSTable with the key. That works for RocksDB key-value lookups, not Cassandra rows.",
        "Assuming the memtable has to be a balanced tree. Cassandra, LevelDB and RocksDB use skip lists.",
      ],
    },
    {
      id: "q-search-near-real-time",
      q: "Why doesn't a newly indexed Elasticsearch document show up in search right away? Why is updating a document relatively expensive?",
      diff: "medium",
      section: "sstables-and-lsm-trees",
      a: `<p>New documents have to wait for a <strong>refresh</strong>, and updates rewrite the whole document. That's because Lucene, the engine under Elasticsearch, is log-structured, much like an LSM-tree.</p>
<ul>
<li><strong>Visibility</strong>: Lucene buffers new documents in memory. They become searchable only when a <em>refresh</em> writes them into a new immutable segment. By default that happens every 1 second. That gap is why Elasticsearch calls itself "near real-time".</li>
<li><strong>Durability</strong>: a refreshed segment isn't necessarily fsynced. A Lucene commit makes segments durable, and Elasticsearch calls that a <em>flush</em>. Until then the <strong>translog</strong> is the write-ahead log (WAL). By default Elasticsearch fsyncs it before acknowledging each indexing request. Refresh makes documents visible. Flush makes segments durable.</li>
<li><strong>Updates</strong>: segments are never modified. Lucene marks the old document as deleted in its segment with a bit, like a tombstone. It indexes the <em>whole</em> new version into a new segment, even if only one field changed.</li>
<li><strong>Merges</strong>: background merges combine small segments and physically drop deleted documents, much like LSM compaction. Each segment has its own sorted term dictionary and postings lists. A search checks every segment and merges the results. Too many small segments slow searches down.</li>
</ul>
<p>If a test needs to see a document right away, call refresh explicitly or use <code>refresh=wait_for</code>. Don't shorten the interval globally. For a large bulk reindex, lengthen or disable the refresh interval. It often helps to drop replicas temporarily, then let merges catch up. Avoid storing busy counters as documents you update frequently.</p>`,
      followups: [
        "How is a Lucene index like an LSM-tree, and how is it different?",
        "What would you tune for a large bulk reindex?",
      ],
      pitfalls: [
        "Thinking documents are updated in place",
        "Confusing refresh (visibility) with flush (durability)",
      ],
    },

    // --- bloom-filters-and-compaction ---
    {
      id: "q03",
      q: "What is a Bloom filter, and why does an LSM-tree use one?",
      diff: "medium",
      section: "bloom-filters-and-compaction",
      a: `<p>A <strong>Bloom filter</strong> tells an LSM-tree which files definitely don't have a key. It's a compact way to test whether a key is in a set, using an m-bit array and k hash functions. Adding a key sets k bits, and a lookup checks the same k bits. Any 0 means "definitely not present". All 1s mean "maybe present": false positives happen, but false negatives never do.</p>
<p>A read by key checks the memtable first, then SSTables from newest to oldest. Without filters, a missing key is the worst case: one disk read in every SSTable. Think of checking whether a username is taken or whether you've already processed an event ID. With one filter per SSTable in memory, the engine skips almost every file without the key. A lookup costs about one disk read.</p>
<ul>
<li><strong>Sizing</strong>: about 10 bits per key with k ≈ 7 gives roughly 1% false positives. For exactly 1%, you need ≈ 9.6 bits per key. For 1 billion keys at 1%, that's about 1.2 GB of RAM.</li>
<li><strong>A false positive</strong> costs one wasted read, never a wrong answer.</li>
<li><strong>No deletions</strong>: clearing a bit could clear one that another key shares, causing a false negative. LSM engines don't need to delete from filters. SSTables never change, and compaction builds a fresh filter for each new file.</li>
<li>Add <strong>tombstoned keys</strong> to the filter just like live keys. Otherwise a read can skip the file with the delete marker and return an older, deleted value from a lower level.</li>
<li><strong>Range scans</strong> don't benefit from ordinary Bloom filters. A scan must merge every overlapping sorted run: the memtable, L0 files and one file per level. Only each file's min/max keys can rule it out, or prefix filters if the range shares a key prefix.</li>
</ul>`,
      followups: [
        "How big is a filter for 1B keys at a 1% false-positive rate?",
        "Why can't you delete a key from the filter?",
      ],
      pitfalls: [
        "Claiming false negatives are possible",
        "Saying Bloom filters speed up range scans",
        "Forgetting that tombstones must be in the filter",
      ],
    },
    {
      id: "q-bloom-sizing",
      q: "For 1 billion keys and a 1% false-positive rate, how much memory does a Bloom filter need? How many hash functions? What if you only have half that memory?",
      diff: "medium",
      section: "bloom-filters-and-compaction",
      a: `<p>Budget about <strong>1.2 GB and 7 hash functions</strong>. In the formulas below, n is the number of keys, m is the number of bits, k is the number of hash functions, and p is the target false-positive rate.</p>
<ul>
<li><strong>Bits per key</strong>: m/n = −ln p / (ln 2)² = 4.61 / 0.48 ≈ <strong>9.6</strong> for p = 1%.</li>
<li><strong>Memory</strong>: 9.6 bits × 10⁹ keys ≈ 9.6 Gbit ≈ <strong>1.2 GB</strong>.</li>
<li><strong>Hash functions</strong>: optimal k = (m/n) · ln 2 ≈ 9.6 × 0.69 ≈ 6.6, so <strong>7</strong>. Engines don't usually compute seven independent hashes. They use one or two hash values to work out the k bit positions, a technique called double hashing.</li>
</ul>
<p><strong>With half the memory</strong>, or ≈ 4.8 bits per key, use p ≈ (1 − e^(−kn/m))^k:</p>
<ul>
<li>Retune k to ≈ 3 and the rate rises to about <strong>10%</strong>. As a rule of thumb, every ~4.8 extra bits per key cuts the rate by 10x. Halving this budget raises it by 10x.</li>
<li>Keep k = 7 and the rate is about <strong>16%</strong>, which is worse. More hash functions fill the smaller array faster.</li>
</ul>
<p>In an LSM engine, a false positive costs one wasted disk read. False negatives never happen. Even a 10% filter saves 90% of the disk reads for missing keys.</p>
<p>The engine builds one filter per SSTable each time compaction writes a new file. Filters only help while they're in RAM. RocksDB can keep them in its block cache or pin them there.</p>
<p>When memory is tight, spend fewer bits on the bottom level. It holds most of the keys and is the last place a lookup checks. RocksDB's <code>optimize_filters_for_hits</code> drops those filters entirely when most looked-up keys exist.</p>`,
      followups: [
        "Why can't you delete keys from a standard Bloom filter?",
        "Why does an LSM engine keep one filter per SSTable instead of one global filter?",
        "Why is a filter of little use for range scans or when nearly every key you look up exists?",
      ],
      pitfalls: [
        "Saying Bloom filters can give false negatives",
        "Forgetting the filter must fit in memory",
        "Using k = 1 to save time without accounting for the much higher false-positive rate",
      ],
    },
    {
      id: "q-tombstones",
      q: "Users delete lots of data from a service backed by Cassandra or RocksDB. Disk usage stays the same, and some reads get slower. Why, and how would you fix it?",
      diff: "medium",
      section: "bloom-filters-and-compaction",
      a: `<p><strong>A delete in an LSM-tree is a write.</strong> It appends a marker called a tombstone. Nothing gets erased yet, and reads have to skip the deleted entries.</p>
<ul>
<li><strong>Why disk usage stays high</strong>: both the old values and the tombstone stay on disk until compaction merges their files. Compaction can drop the marker only when no older copy can exist below it. That happens at the bottom level or once compaction has merged every overlapping file. Cassandra also waits until the marker is older than <code>gc_grace_seconds</code>, which defaults to 10 days. Otherwise, repair could bring back the data from a replica that missed the delete. Compaction itself needs temporary free space.</li>
<li><strong>Why reads slow down</strong>: reads have to step over tombstones. Range scans through heavily deleted data are especially slow. So are queues that insert, read the oldest item, then delete it: each scan starts with dead entries. Cassandra warns at 1,000 tombstones per query and aborts at 100,000. In 2017, Discord ran into this in a channel where nearly all messages had been deleted. Reads scanned millions of tombstones and caused long garbage collection (GC) pauses.</li>
</ul>
<p><strong>Fixes</strong>, roughly in order of preference:</p>
<ul>
<li>Use time-bucketed partitions and start queries after the region you know has been deleted.</li>
<li>Use TTLs (expiration times) with time-window compaction. The engine can drop whole expired files without rewriting anything.</li>
<li>Prefer range or partition deletes to millions of single-row tombstones. RocksDB's <code>DeleteRange</code> writes one range tombstone.</li>
<li>Shorten <code>gc_grace_seconds</code> only if repairs reliably finish within it. Trigger compaction on affected tables or ranges if needed, and watch the free disk space and I/O load.</li>
<li>Track tombstones per read, the ratio of tombstones that can be dropped, and bytes awaiting compaction.</li>
</ul>`,
      followups: [
        "How could a replica that missed a delete bring data back if Cassandra dropped its tombstone right after compaction? (Chapter 5)",
        "How does time-window compaction make expiring data cheap?",
      ],
      pitfalls: [
        "Assuming DELETE frees space immediately",
        "Lowering gc_grace_seconds without making repairs more frequent",
      ],
    },

    {
      id: "q-compaction-strategy",
      q: "How would you choose between size-tiered and leveled compaction for a table in Cassandra or RocksDB?",
      diff: "medium",
      section: "bloom-filters-and-compaction",
      a: `<p>Frame it as <strong>which amplification the table can afford</strong>, then match it to the workload. Size-tiered means fewer rewrites. Leveled means fewer files to check on reads and less disk space.</p>
<ul>
<li><strong>Size-tiered</strong> (Cassandra STCS, RocksDB universal) merges several SSTables of similar sizes into one bigger file. The engine rewrites each byte only a few times, so write amplification is low. But a key can be in several overlapping files. Reads check more files, and old versions take up space for longer. A big merge needs about as much temporary space as its input files. In the worst case, plan for as much free disk as you have data.</li>
<li><strong>Leveled</strong> is the default in LevelDB and RocksDB, and Cassandra calls it LCS. Each level below L0 is one sorted run of small, non-overlapping files, and each level is about 10x larger than the one above. A read by key checks at most one file per level, and space amplification stays near 1.1x. The cost is rewrites. Each byte is rewritten roughly once per level, along with up to ~10x as much overlapping data, so 10–30x total write amplification is commonly reported.</li>
<li><strong>Time-window</strong> (Cassandra TWCS) groups files by time window and leaves closed windows alone. When the TTL expires, the engine can drop whole files. This is ideal for append-only time series but works poorly if writes come out of order or update old rows.</li>
</ul>
<p>Pick size-tiered for data you mainly insert and rarely read or update, such as logs and events. Pick leveled for read- or update-heavy tables with latency targets, or when disk space is tight. Make sure there's write bandwidth to spare. For time series with a retention TTL, pick time-window.</p>
<p>Cassandra 5.0's Unified Compaction Strategy lets you tune anywhere between tiered and leveled. You don't have to commit to one end of that range.</p>
<p><strong>Verify in production.</strong> Track SSTables per read with Cassandra's <code>nodetool tablehistograms</code>. Watch pending compaction bytes, RocksDB write stalls, free disk space and p99 latency. Run benchmarks long enough for compaction to reach a steady state.</p>`,
      followups: [
        "Why does a size-tiered table need so much free disk?",
        "Why does time-window compaction break down with out-of-order writes?",
        "What happens if leveled compaction can't keep up with the write rate?",
      ],
      pitfalls: [
        "Choosing leveled for a write-heavy ingest table and then fighting compaction debt",
        "Running size-tiered compaction on a nearly full disk",
        "Answering without naming the read, write and space costs of each",
      ],
    },
    // --- b-trees ---
    {
      id: "q-why-btree-not-bst",
      q: "Why do databases use B-trees rather than binary search trees for indexes? How many disk reads does a lookup in a billion-row table take?",
      diff: "easy",
      section: "b-trees",
      a: `<p>A B-tree packs hundreds of keys onto each page, so a lookup in a billion-row table usually takes <strong>1–2 disk reads</strong>. On disk, the cost comes from pages read, not comparisons. Both trees are O(log n), but the base of the logarithm determines how many levels you visit.</p>
<ul>
<li><strong>Binary search tree</strong>: each node holds one key and has two children, so a billion keys need about log₂(10⁹) ≈ 30 levels. Each level costs a separate random read. On a spinning disk, that's about 30 × 10 ms ≈ 0.3 seconds per lookup. Each read fetches a whole page just to use a few bytes.</li>
<li><strong>B-tree</strong>: each node is a page holding hundreds of keys. With a branching factor of 500, three levels address 125 million pages and four address 62.5 billion. That puts a billion rows at about <strong>4 levels</strong>.</li>
<li><strong>Caching</strong>: with 500 rows per leaf, a billion rows fill 2 million leaves. Everything above them fits in the buffer pool: 1 + 8 + 4,000 pages, or about 16 MB with 4 KB pages. A lookup typically reads only the leaf from disk, and sometimes its parent. That's 1–2 actual reads.</li>
</ul>
<p>Pages split when full, and the tree grows only at the root. That keeps all leaves at the same depth. Links between neighboring leaves make range scans cheap.</p>
<p>Binary structures are still fine in memory, where reading a node doesn't cost disk I/O. LSM memtables use skip lists or balanced trees.</p>`,
      followups: [
        "Why does growing the table 1000× add only about one more level?",
        "Why is a skip list a reasonable choice for an LSM memtable?",
      ],
      pitfalls: [
        "Quoting O(log n) without saying what the base is",
        "Forgetting that the upper levels are cached, so most lookups need only 1–2 disk reads",
      ],
    },
    {
      id: "q-btree-vs-bplustree",
      q: "What's the difference between a B-tree and a B+tree, and why do databases use B+trees?",
      diff: "easy",
      section: "b-trees",
      a: `<p>A <strong>B+tree stores all values in its leaves</strong>. A classic B-tree can also store values in internal pages. Both are balanced trees of fixed-size pages with hundreds of children per page. Neither is a binary tree.</p>
<ul>
<li><strong>Classic B-tree</strong>: internal pages hold keys <em>together with</em> their values (or row pointers), so some lookups finish at an internal page.</li>
<li><strong>B+tree</strong>: internal pages hold only separator keys and pointers to their children. Values all live in the leaves, which link to their neighbors.</li>
</ul>
<p><strong>Why databases prefer B+trees</strong>:</p>
<ul>
<li>More separators fit per page, so the branching factor is higher and the tree shallower.</li>
<li>Every lookup goes to the same depth, so cost is predictable.</li>
<li>Range scans descend once, then walk the leaf chain sideways without climbing back up.</li>
<li>Separator keys only guide searches. Shortening them with key abbreviation or suffix truncation lets a page point to even more children.</li>
</ul>
<p>Nearly every database "B-tree" is a B+tree variant. Examples include InnoDB, PostgreSQL's nbtree (a Lehman–Yao B-link tree), SQL Server and SQLite's table trees. SQLite's index trees, by contrast, are plain B-trees.</p>
<p>When a B+tree leaf splits, the first key in the right leaf gets <em>copied</em> into the parent. When an internal page splits, its middle key <em>moves</em> up.</p>`,
      followups: [
        "Why does a higher branching factor matter so much on disk?",
        "How does a range scan work in a B+tree?",
      ],
      pitfalls: [
        "Describing either as a binary tree",
        "Saying B+trees store values in internal nodes",
      ],
    },
    {
      id: "q-uuid-primary-key",
      q: "Why can random UUIDv4 primary keys hurt insert throughput in MySQL InnoDB, and what would you change?",
      diff: "medium",
      section: "b-trees",
      a: `<p>Random UUIDs scatter inserts across the table. InnoDB stores the table as a <strong>B+tree clustered on the primary key</strong>, so that key decides where every row goes on disk. Switch to keys that increase over time to keep inserts near each other.</p>
<ul>
<li><strong>Locality</strong>: random keys can land on any leaf page. That means the whole index is in use for writes. Once it no longer fits in the buffer pool, inserts need random reads before they can write. Modified pages that need writing back are spread throughout the tree.</li>
<li><strong>Splits and fill</strong>: splits happen all over the tree and leave pages between 1/2 and 15/16 full. That makes the index bigger and more fragmented. Sequential keys always append at the right edge, keep one hot page in cache and leave pages about 15/16 full.</li>
<li><strong>Secondary indexes</strong>: every InnoDB secondary index stores the primary key. A 16-byte UUID makes them all bigger, and a 36-character string makes them bigger still.</li>
</ul>
<p><strong>What to change</strong>:</p>
<ul>
<li>Use a <code>BIGINT AUTO_INCREMENT</code> primary key. Keep the UUID as a separate unique column for external use.</li>
<li>Or use <strong>time-ordered IDs</strong> such as UUIDv7 (RFC 9562), ULID or Snowflake-style IDs. They insert near the right edge, like auto-increment keys.</li>
<li>Store UUIDs as <code>BINARY(16)</code>, not <code>CHAR(36)</code>. MySQL 8.0's <code>UUID_TO_BIN(uuid, 1)</code> also reorders the time fields of a v1 UUID.</li>
</ul>
<p>PostgreSQL stores the table as a heap rather than clustering it by key. The table itself avoids this problem, but a B-tree index on a random UUID still suffers. Touching many different pages after each checkpoint also puts more full-page images in the WAL.</p>`,
      followups: [
        "Why do random keys hurt an LSM engine much less? How does buffering and sorting writes in the memtable shift the cost to compaction?",
        "Why can increasing keys create a hot spot on the last partition of a range-partitioned database? (Chapter 6)",
      ],
      pitfalls: [
        "Blaming slow comparisons instead of locality and page splits",
        "Ignoring the hot-spot trade-off of sequential keys in distributed stores",
      ],
    },

    // --- write-ahead-log ---
    {
      id: "q04",
      q: "Why do B-trees need a write-ahead log?",
      diff: "medium",
      section: "write-ahead-log",
      a: `<p>A <strong>write-ahead log</strong> lets a database recover if a crash interrupts a B-tree update. The tree overwrites pages in place, and a single change can touch several pages. A split rewrites the old leaf, creates a new leaf and updates the parent. The disk writes these pages one at a time, in whatever order the buffer manager and OS choose.</p>
<p>Crash in the middle and the parent might point to a leaf that lost half its keys. Or a page might end up with no pointer to it. You can lose keys committed long ago as well as the insert in progress. Even one page write can be <strong>torn</strong>, or only partly written: an 8–16 KB page is larger than the hardware can write atomically.</p>
<p><strong>The WAL protocol</strong>:</p>
<ul>
<li><strong>Log before data</strong>: every modification goes into the log before the changed page can reach disk.</li>
<li><strong>Commit after log</strong>: the database acknowledges a transaction only once fsync has made its log records durable. With group commit, many transactions share one fsync.</li>
<li>The database flushes modified pages later, in any order. On restart it <strong>redoes</strong> changes from the last checkpoint. Each page stores the log sequence number (LSN) of its last applied change, so redo skips changes the page already has. That's why redo is safe to repeat if recovery itself crashes.</li>
<li><strong>Checkpoints</strong> limit how much log the database must replay and let it recycle old log records.</li>
<li><strong>Torn pages</strong> need an intact copy. PostgreSQL logs a full page image on the first change after each checkpoint (<code>full_page_writes</code>). InnoDB writes pages through a doublewrite buffer. Checksums detect damage.</li>
</ul>
<p>The WAL handles crashes, not concurrency. For that, <strong>latches</strong> (short-term locks on in-memory pages) keep concurrent threads from seeing half-modified pages.</p>
<p>LMDB takes a different route with a <strong>copy-on-write B-tree</strong>. It leaves existing pages alone, writes new copies up to the root and swaps the root pointer atomically. It doesn't need a redo log.</p>`,
      followups: [
        "What is a checkpoint for?",
        "How does LMDB avoid a WAL?",
      ],
      pitfalls: [
        "Replacing the WAL with fsync on every page. That doesn't make several page writes atomic.",
        "Saying 'write a log' without explaining 'log before data' and 'commit after log'",
      ],
    },
    {
      id: "q-crash-recovery",
      q: "Power fails while a B-tree database is writing modified pages to disk. How does the database get back to a consistent state?",
      diff: "hard",
      section: "write-ahead-log",
      a: `<p>The database <strong>replays the write-ahead log (WAL)</strong> to put the pages back in a consistent state. Before the crash, it logged every change before writing the page to disk. It acknowledged each commit only after fsync made the log records durable.</p>
<p>The database flushed modified (dirty) pages when it got around to them, in no particular order. Some pages on disk are new, some are old, and one might be torn, or only partly written.</p>
<p><strong>On restart</strong>:</p>
<ol>
<li><strong>Start from the last checkpoint.</strong> The checkpoint record says where in the log to start redoing changes. Everything earlier is already on disk.</li>
<li><strong>Repair torn pages.</strong> You can't apply a partial change to a damaged page. InnoDB first restores a torn page from its intact copy in the doublewrite buffer. PostgreSQL needs no separate pass. The first WAL record for each page after the checkpoint holds a full page image. Redo replaces the torn page with that image before applying later records. Checksums detect damage that slips past both methods.</li>
<li><strong>Redo forward.</strong> For each log record, compare its log sequence number (LSN) with the one stored in the target page. Apply the change if the page's LSN is lower. Otherwise, skip it. Redo is idempotent, meaning it's safe to repeat. A crash <em>during</em> recovery just restarts it.</li>
<li><strong>Undo uncommitted work</strong> if the engine needs to. ARIES-style engines such as InnoDB use undo information to roll back transactions with no commit record (Chapter 7). PostgreSQL doesn't need an undo pass. Under MVCC, readers can't see row versions from uncommitted transactions.</li>
</ol>
<p>Frequent checkpoints shorten recovery but mean more page writes. In PostgreSQL they also mean more full-page images in the WAL.</p>
<p>This all assumes fsync really means "on stable storage". In 2018 ("fsyncgate"), PostgreSQL developers found that a failed fsync on Linux could drop dirty pages and clear the error. A retry could then report success falsely. PostgreSQL now panics and recovers from the WAL instead.</p>
<p>LMDB uses a <strong>copy-on-write B-tree</strong> instead. The old root is always consistent, so recovery means using the last committed root.</p>`,
      followups: [
        "Why is redo idempotent?",
        "What does a checkpoint buy you, and what does it cost?",
        "How does an LSM engine recover its memtable?",
      ],
      pitfalls: [
        "Assuming fsync on each page makes writes to several pages atomic",
        "Forgetting torn pages",
        "Confusing the WAL with application logs or with the replication log format",
      ],
    },

    // --- lsm-vs-btree ---
    {
      id: "q01",
      q: "How do LSM-trees and B-trees differ? When would you pick each?",
      diff: "hard",
      section: "lsm-vs-btree",
      a: `<p>Don't answer with "LSM for writes, B-tree for reads". Frame it as <strong>which amplification you pay</strong>: write, read or space. Amplification means how much extra writing, reading or disk space the engine needs.</p>
<ul>
<li><strong>B-tree</strong> (InnoDB, PostgreSQL, SQL Server, WiredTiger): the engine updates fixed-size 4–16 KB pages in place and protects them with a write-ahead log (WAL).
<ul>
<li><em>Write amplification</em>: the engine writes every change at least twice, once to the WAL and once to the page. It rewrites the entire page even if only a few bytes changed. Splits and doublewrite add more writes.</li>
<li><em>Read amplification</em>: follow one path from the root to a leaf. That's usually 1–2 disk reads because the upper levels are cached.</li>
<li><em>Space amplification</em>: splits leave pages roughly 50–94% full, so some space goes to fragmentation.</li>
</ul></li>
<li><strong>LSM-tree</strong> (RocksDB, Cassandra, HBase, ScyllaDB): the engine logs writes in the WAL and buffers them in a memtable. It flushes that buffer as immutable SSTables and merges them during compaction.
<ul>
<li><em>Write amplification</em>: compaction rewrites data. In the worst case, leveled compaction can cost about the size ratio (~10) per level. 10–30x total is commonly reported. Size-tiered compaction rewrites less.</li>
<li><em>Read amplification</em>: reads check the memtable and several files. Bloom filters bring exact-key lookups down to about one read. Range scans must merge every overlapping run.</li>
<li><em>Space amplification</em>: it depends on the strategy. Expect about 1.1x with leveled compaction, and often 2x+ at the worst point with size-tiered. There are no half-empty pages, so the data compresses better.</li>
</ul></li>
</ul>
<p><strong>Operational differences</strong>:</p>
<ul>
<li><strong>Shared bandwidth</strong>: the WAL, flushes and compaction compete for the same disk write bandwidth. Compaction needs more bandwidth as the database grows. If it falls behind, files pile up. That's compaction debt. Reads touch more files, disk usage grows, and RocksDB eventually stalls writes. Watch for it in p99 latency. A B-tree pays its costs as it goes, so its latency is smoother.</li>
<li><strong>One copy per key</strong>: in a B-tree each key lives in exactly one place. That makes index-range locks for serializable isolation straightforward (Chapter 7).</li>
<li>Both can compress: InnoDB has page compression and WiredTiger has block compression. LSM-trees compress better.</li>
</ul>
<p>Pick an LSM for write-heavy ingest, or when the size of the dataset makes compression savings matter. It can also help when SSD endurance is a concern. Facebook moved its main MySQL user database from compressed InnoDB to MyRocks and reported using roughly half the storage.</p>
<p>Pick a B-tree for read-heavy OLTP, predictable latency, or transactions that often scan ranges. PostgreSQL and MySQL also give you mature tooling. Then <strong>benchmark your own workload</strong>. Published benchmarks disagree because they use different value sizes, cache sizes and settings.</p>`,
      followups: [
        "How does key-value separation (WiscKey/BlobDB) reduce write amplification for large values?",
        "Why can a B-tree still be fine on SSDs?",
        "What do you monitor in production for each?",
      ],
      pitfalls: [
        "Assuming an LSM is always faster for writes. Compaction can dominate the cost.",
        "Assuming B-trees can't compress. InnoDB and WiredTiger do, though LSMs compress better.",
        "Calling LSM space amplification good without naming the compaction strategy",
      ],
    },
    {
      id: "q-design-write-heavy-store",
      q: "Design a storage engine that takes 200,000 small sensor writes per second. It needs exact-key lookups and short time-range scans per device. What would you choose, and what would you monitor?",
      diff: "hard",
      section: "lsm-vs-btree",
      a: `<p><strong>Choose an LSM-tree.</strong> Append each write to the WAL and insert it in the memtable. Flush the memtable later as a sorted SSTable. That turns 200k random-key writes per second into sequential I/O.</p>
<ul>
<li><strong>Key design</strong>: use <code>(device_id, timestamp)</code>. One device's readings are contiguous on disk, so a time-range scan reads one sequential range. Partition by device across nodes and replicate (Chapters 5–6). In Cassandra, use <code>(device_id, day)</code> as the partition key and <code>timestamp</code> as the clustering key.</li>
<li><strong>Durability</strong>: use a WAL with group commit. Decide when to fsync. You can fsync before acknowledging, or acknowledge after a periodic sync and rely on replication. Say what an acknowledged write survives.</li>
<li><strong>Reads</strong>: Bloom filters bring exact-key lookups down to about one read. Ordinary Bloom filters don't help range scans, but prefix filters on <code>device_id</code> do. Time ranges for each file let scans skip old files.</li>
<li><strong>Compaction</strong>: for mostly appended data with a retention TTL, use time-window or size-tiered compaction. You can drop whole expired files, with almost no rewriting. Use leveled only if you have many updates and read latency matters most.</li>
</ul>
<p><strong>Back of the envelope</strong>: 200k × ~100 B = 20 MB/s of incoming data, or about 1.7 TB per day before compression and replication. At around 10x leveled write amplification, that's ~200 MB/s, or about 17 TB per day of physical writes.</p>
<p>That's why you spread writes across nodes, prefer time-window compaction and check SSD endurance in drive writes per day. Compressing repetitive sensor data can offset much of that cost.</p>
<p><strong>Monitor</strong> the L0 file count and pending compaction bytes to see if compaction is falling behind. Watch for write stalls or slowdowns, and track p99 read and write latency. Also check space amplification, tombstone counts, WAL fsync latency and spare disk write bandwidth.</p>`,
      followups: [
        "What if values were 10 KB images rather than 100-byte readings? How could key-value separation in WiscKey, BlobDB or Titan help?",
        "How do you delete data older than 30 days cheaply?",
        "When would you still pick PostgreSQL (a B-tree) here?",
      ],
      pitfalls: [
        "Ignoring the extra writes from compaction and what happens when it falls behind",
        "Leaving out the WAL and fsync policy that says which acknowledged writes survive a crash",
        "Claiming Bloom filters speed up range scans",
      ],
    },

    // --- other-indexes ---
    {
      id: "q05",
      q: "What does it mean for an index to be clustered? How is that different from a secondary index?",
      diff: "easy",
      section: "other-indexes",
      a: `<p>Two separate questions that people often blur: <strong>which key</strong> the index is on (primary or secondary), and <strong>where the row lives</strong> (clustered or heap).</p>
<ul>
<li><strong>Which key?</strong> A <em>primary</em> index uses the primary key. A <em>secondary</em> index uses one or more other columns, and its keys don't have to be unique.</li>
<li><strong>Where does the row live?</strong> A <em>clustered</em> index stores the full row in its leaves. The table <em>is</em> that index, so there can be at most one per table. Otherwise the rows live in a <em>heap file</em>, and indexes point to the row's location.</li>
</ul>
<p><strong>Two real designs</strong>:</p>
<ul>
<li><strong>MySQL InnoDB</strong>: the table is a B+tree clustered on the primary key. A secondary index stores the <em>primary-key value</em> instead of a row location. That means two B-tree descents: one to find the key and another to find the row. In exchange, secondary indexes don't change when rows move or when you update non-indexed columns.</li>
<li><strong>PostgreSQL</strong>: every table is a heap. Every index points to a tuple ID (ctid), even the primary key's index. Each hit costs one extra heap read. Under MVCC, every UPDATE writes a new row version, usually at a new ctid. That means a new entry in every index unless the update can use HOT. For HOT, no indexed column can change and the page needs room. That was Uber's main complaint about write amplification when it moved to MySQL in 2016.</li>
</ul>
<p>A <strong>covering index</strong> is the middle ground. Store a few extra columns with <code>INCLUDE</code> in PostgreSQL 11+ or SQL Server. An index-only scan can answer busy queries without visiting the row.</p>`,
      followups: [
        "Why might updates touch every index in PostgreSQL but not in InnoDB?",
        "What is an index-only scan?",
      ],
      pitfalls: [
        "Treating 'non-clustered' and 'secondary' as synonyms. One describes where rows live, the other which key the index uses.",
        "Saying InnoDB secondary indexes store a row id or physical pointer",
      ],
    },
    {
      id: "q-composite-index-order",
      q: "Say you have an index on (last_name, first_name). Can it efficiently handle WHERE last_name = ? alone? What about WHERE first_name = ? alone? Can it handle WHERE last_name = ? AND first_name LIKE 'A%'? How about ORDER BY last_name, first_name? How do you choose column order?",
      diff: "medium",
      section: "other-indexes",
      a: `<p>The index works well for last-name lookups and the requested sort, but not for first-name lookups alone. Think of a concatenated index <strong>like a phone book</strong>: it sorts by last_name first, then by first_name within each last name. Queries are efficient when the matches are all in one contiguous range.</p>
<ul>
<li><code>WHERE last_name = ?</code>: <strong>yes</strong>. The matches are together. A range on last_name works too.</li>
<li><code>WHERE first_name = ?</code>: <strong>not efficiently</strong>. Matches are scattered under every last name, so the engine scans the whole index or the table. Oracle, MySQL 8.0.13+ and PostgreSQL 18+ can sometimes <em>skip-scan</em> if the leading column has few distinct values. That means jumping from one last_name value to the next.</li>
<li><code>WHERE last_name = ? AND first_name LIKE 'A%'</code>: <strong>yes</strong>. An exact match on the first column and a range on the second still gives you one contiguous key range.</li>
<li><code>ORDER BY last_name, first_name</code>: <strong>yes</strong>. The index already delivers rows in that order, so there's no sort step.</li>
</ul>
<p><strong>The catch with ranges</strong>: if you use a range on the first column, the second can't narrow the scan. For <code>last_name &gt; 'M' AND first_name = 'Ann'</code>, the engine scans every last name after M. It can check first_name in each index entry, but it can't skip ahead.</p>
<p><strong>Choosing column order</strong>: match your most important queries. Put columns tested for equality first, then the range or sort column. Add covering columns with INCLUDE for busy queries.</p>
<p>No concatenated index handles two independent ranges efficiently, such as latitude and longitude. Use a space-filling curve or an R-tree for that.</p>`,
      followups: [
        "Why can't a (lat, lng) index answer a bounding-box query efficiently?",
        "Would two single-column indexes work as well as one composite index?",
      ],
      pitfalls: [
        "Assuming column order doesn't matter",
        "Expecting two single-column indexes to act like one composite index. Combining them with bitmap AND or index merge is slower.",
      ],
    },
    {
      id: "q-covering-index-slow-query",
      q: "A query filters on an indexed column but is still slow. What could be going on, and when does a covering index help?",
      diff: "medium",
      section: "other-indexes",
      a: `<p>Using an index can still mean fetching a row for every match. A <strong>covering index</strong> can save those trips if it has every column the query needs.</p>
<p>A regular lookup walks the index once to find the matching entries. Then it fetches each matching row: a heap read in PostgreSQL, or another trip down the clustered index in InnoDB. A filter that matches 50,000 rows can mean 50,000 random reads.</p>
<p><strong>Common causes</strong>:</p>
<ul>
<li><strong>Low selectivity</strong>: the filter matches a large share of the table. Fetching rows one at a time costs more than a sequential scan, so the planner may rightly skip the index.</li>
<li><strong>The index doesn't match the query</strong>: the filter might leave the first column of a composite index unconstrained. It might apply a function or implicit cast to the column. For example, <code>WHERE lower(email) = ?</code> needs an expression index. A leading wildcard like <code>LIKE '%abc'</code> is another mismatch. An <code>ORDER BY</code> the index can't deliver forces a big sort.</li>
<li><strong>Bad estimates</strong>: stale statistics steer the planner to the wrong plan.</li>
</ul>
<p>Put the columns a query needs in the index, either as keys or as extra columns with <code>INCLUDE</code> in PostgreSQL 11+ and SQL Server. The engine can answer from the index alone, with an <strong>index-only scan</strong>. In InnoDB every secondary index already carries the primary key. Queries that need only the indexed columns and that key are covered automatically.</p>
<p>There's a PostgreSQL caveat. Even an index-only scan visits the heap for pages the visibility map doesn't mark all-visible. Covering indexes pay off most on tables that get vacuumed regularly.</p>
<p><strong>How to check</strong>: run <code>EXPLAIN (ANALYZE, BUFFERS)</code> and compare estimated and actual row counts. Check for Index Only Scan versus Index Scan, and look at the heap-fetch count. Cover only the busiest queries: the bigger index adds work to every write.</p>`,
      followups: [
        "How does PostgreSQL's visibility map affect heap reads during an index-only scan?",
        "Which columns does every InnoDB secondary index already cover?",
      ],
      pitfalls: [
        "Assuming any query that uses an index is fast",
        "Adding more single-column indexes instead of one index that matches the query",
      ],
    },
    {
      id: "q-geo-proximity",
      q: "Design the index behind 'find restaurants within 2 km of me' for 10 million restaurants.",
      diff: "medium",
      section: "other-indexes",
      a: `<p>Index geographic cells or use a <strong>spatial index</strong>. One sorted index can't narrow two independent ranges. A B-tree on <code>(lat, lng)</code> narrows only latitude. It returns a band around the whole planet that you still have to filter.</p>
<p><strong>Option 1: a space-filling curve over an ordinary index.</strong></p>
<ul>
<li>Encode each point as a geohash (Z-order), an S2 cell ID or an H3 cell ID. Put that 1-D key in a normal B-tree or LSM. Nearby points mostly share a prefix.</li>
<li>Query the cells that cover the circle, then filter candidates by exact distance. Points just across a cell boundary can have very different codes, so <strong>always include neighboring cells</strong>.</li>
<li>Pick cells at least as large as the radius, so the user's cell and its 8 neighbors cover the circle. For 2 km, use 5-character geohash cells, about 4.9 km × 4.9 km at the equator. A 6-character cell is about 1.2 km × 0.6 km, so you need a bigger block of cells. Or use S2's region coverer to find cells that cover the circle, then run one range scan per cell.</li>
</ul>
<p><strong>Option 2: a spatial index</strong> such as an R-tree. PostGIS on PostgreSQL's GiST answers bounding-box and nearest-neighbor queries directly. For nearest neighbors, use <code>ORDER BY location &lt;-&gt; point</code>.</p>
<p><strong>Things to discuss</strong>:</p>
<ul>
<li><strong>Uneven density</strong>: think Manhattan versus the countryside. Use adaptive cells, such as quadtrees or multiple S2 levels, or vary the search radius to keep the candidate count in check.</li>
<li><strong>Moving objects</strong>: drivers may send a new location every few seconds. An in-memory cell index can keep up with that update rate. Redis GEO, for example, stores geohash scores in a sorted set.</li>
<li><strong>Scale</strong>: 10 million mostly static points at a few hundred bytes each fit comfortably in one machine's memory. Shard by region (Chapter 6) only when the write or query rate demands it.</li>
</ul>`,
      followups: [
        "Why must you search neighboring cells, not just the user's cell?",
        "How would you handle drivers whose location changes every few seconds?",
      ],
      pitfalls: [
        "Indexing latitude and longitude separately and intersecting two huge result sets",
        "Ignoring the cell-boundary problem",
      ],
    },
    {
      id: "q-in-memory-why-fast",
      q: "Why is an in-memory database such as Redis or VoltDB fast, and how can it still be durable?",
      diff: "medium",
      section: "other-indexes",
      a: `<p>"RAM is faster than disk" is only part of the answer. A disk-based engine with enough memory also serves hot data without disk reads, from its buffer pool or the OS page cache. An in-memory database mainly skips the work of managing disk pages.</p>
<p><strong>Where the speed comes from</strong>:</p>
<ul>
<li><strong>No disk-format encoding</strong>: the engine uses its data structures directly in memory. It doesn't lay them out or serialize them into pages.</li>
<li><strong>No buffer pool to manage</strong>: no looking up pages, pinning them in memory, evicting them or taking page latches.</li>
<li><strong>Little or no locking</strong>: Redis runs commands on a single thread. VoltDB runs them in order within each partition. Both avoid most of the work of concurrency control.</li>
<li><strong>More data structures</strong>: sorted sets, priority queues and HyperLogLogs are easy in memory and awkward on disk.</li>
</ul>
<p><strong>How it stays durable</strong>:</p>
<ul>
<li>Redis AOF is an <strong>append-only log</strong> of operations. For syncing it, <code>appendfsync always</code> is safest and slowest. The default, <code>everysec</code>, can lose about a second of writes. With <code>no</code>, Redis leaves syncing to the OS.</li>
<li><strong>Periodic snapshots</strong>, such as Redis RDB, limit how much of the log needs replaying.</li>
<li><strong>Replication</strong> keeps copies on other nodes. Some systems also use battery-backed RAM.</li>
</ul>
<p>On restart, the database reloads from a snapshot plus the log, or from a replica. So <strong>recovery time grows with the dataset</strong>.</p>
<p>Anti-caching lets the database hold more than fits in RAM. It moves rarely used records to disk and loads them back on access. Memcached, by contrast, is a pure cache. Losing everything on restart is acceptable.</p>`,
      followups: [
        "What do you trade off between Redis's appendfsync settings?",
        "Why can a disk-based database with a huge buffer pool still be slower?",
      ],
      pitfalls: [
        "Claiming in-memory databases can't be durable",
        "Attributing all of the speed-up to avoiding disk reads",
      ],
    },

    // --- oltp-vs-olap ---
    {
      id: "q07",
      q: "What's a star schema and why is it used in warehouses?",
      diff: "easy",
      section: "oltp-vs-olap",
      a: `<p>A <strong>star schema</strong> gives analysts a simple way to query events by putting them in one large fact table. Use one row per event at the finest level of detail that's useful, such as an order line, a page view or a click. The fact table stores measures like quantity, net price and cost.</p>
<p>Foreign keys point to small <strong>dimension tables</strong> that describe who, what, where, when, how and why. Examples are customer, product, store, promotion and date. Draw it out and the dimension tables surround the fact table like the points of a star.</p>
<p><strong>Why warehouses use it</strong>:</p>
<ul>
<li>Analytic queries follow the same pattern: filter and group by dimension attributes, then aggregate fact columns. That's one big table and a few joins to small tables. BI tools can generate that predictable SQL.</li>
<li>Fact tables are huge and wide, often 100+ columns. A query usually needs only a handful, which suits column-oriented storage.</li>
<li><strong>Date is a dimension</strong> rather than just a timestamp. You can query calendar attributes like public holidays, fiscal quarters and weekdays directly.</li>
<li>Compared with Chapter 2's OLTP advice, a star schema is <strong>deliberately denormalized</strong>. It repeats dimension attributes. In a system that mostly reads, analysts value simple queries more than efficient updates.</li>
</ul>
<p>A <strong>snowflake schema</strong> normalizes dimensions further into smaller tables. For example, product can point to separate brand and category tables. That means more joins. Analysts usually prefer the simpler star that Kimball's dimensional modeling popularized.</p>`,
      followups: [
        "When would you split a dimension into smaller tables in a snowflake schema?",
        "What grain would you choose for an orders fact table, meaning what does one row represent?",
      ],
      pitfalls: [
        "Applying OLTP normalization rules to a warehouse schema by reflex",
        "Storing dates only as timestamps, with no date dimension",
      ],
    },
    {
      id: "q-analytics-on-prod",
      q: "The product team wants dashboards over two years of order history. Why not query the production PostgreSQL database, and what would you build instead?",
      diff: "medium",
      section: "oltp-vs-olap",
      a: `<p>Keep dashboard scans off the production primary. Start with a read replica if you need something quick, or use a columnar warehouse for large analytics queries.</p>
<p>Dashboards scan most of two years of history and aggregate just a few columns. Production PostgreSQL is tuned for small transactions that look up data by key. Dashboard scans compete with customer-facing queries for disk bandwidth, buffer pool space and CPU. They also push frequently used pages out of the buffer pool.</p>
<p>Because PostgreSQL stores data by row, a scan reads whole rows even if you only need three columns. Indexes don't help when a query reads most of the table.</p>
<p><strong>Options, from simplest to more involved</strong>:</p>
<ol>
<li><strong>A read replica</strong> is quick to set up and keeps the load off the primary. It's still a row store, so queries stay slow as data grows. Long queries can also conflict with replication. The replica may cancel queries or fall behind.</li>
<li>Use <strong>a columnar warehouse</strong> such as BigQuery, Snowflake, Redshift or ClickHouse. Feed it through ETL/ELT with nightly or hourly batch loads. For freshness on the order of minutes, use change data capture (CDC) from the WAL, for example with Debezium feeding Kafka (Chapter 11). Use a star schema with <code>fact_orders</code> at one row per order line. Add dimensions for date, customer, product and region.</li>
<li>Use <strong>materialized views or rollups</strong> for the busiest dashboards, such as daily revenue per region. Refresh them on a schedule or update them as new data arrives.</li>
</ol>
<p>First pin down how fresh the data must be. That tells you whether to use batch loads or streaming. Work out cost and who can access customer data. Decide how the pipeline handles upstream column renames (schema evolution, Chapter 4).</p>
<p>If near-real-time analytics on operational data is a hard requirement, HTAP options that support both workloads are worth mentioning. Examples include TiDB with TiFlash and SQL Server columnstore indexes.</p>`,
      followups: [
        "How fresh does the data need to be, and how does that change the pipeline?",
        "What is the fact table here and what are the dimensions?",
        "How do you handle a column renamed in the OLTP schema?",
      ],
      pitfalls: [
        "'Just add an index' for a query that reads most of the table",
        "Ignoring the operational risk to the OLTP system",
      ],
    },

    // --- column-storage ---
    {
      id: "q02",
      q: "Why is column-oriented storage better for analytics?",
      diff: "medium",
      section: "column-storage",
      a: `<p>A <strong>column store reads only the columns the query needs</strong>. Analytic queries can scan a huge number of rows yet need very few columns. Think of <code>SELECT region, SUM(revenue) ... GROUP BY region</code> on a 100-column fact table.</p>
<p>A row store has to read and parse entire rows, then discard what it doesn't need. A column store keeps each column in its own file, <strong>with every file in the same row order</strong>. That pays off in three ways:</p>
<ol>
<li><strong>Less I/O</strong>: the amount you read depends on the columns you use, not the width of the whole row. Read 3 of 100 similar-width columns and the reduction is about 100/3 ≈ <strong>33x less I/O</strong>.</li>
<li><strong>Compression</strong>: one column holds one type and often few distinct values, like about 200 countries or a handful of statuses. Dictionary encoding is the most common technique. Along with bitmaps and run-length encoding (RLE), it can typically shrink raw data several times over. The savings can be much larger for sorted columns with few distinct values. Sort order helps RLE because the first sort key forms long runs.</li>
<li><strong>Vectorized execution</strong>: query operators process batches of values that fit in cache. They do it in tight loops, often with SIMD. Bitmap AND/OR can test WHERE clauses directly on compressed data.</li>
</ol>
<p><strong>Where it loses</strong>: fetching a whole row with <code>SELECT * WHERE id = ?</code> takes a read per column file. A row store is better at single-row lookups. Single-row writes are expensive too, so column stores buffer writes and merge them in bulk.</p>
<p>Watch the name: Cassandra and HBase "column families" are <em>not</em> column-oriented storage. They store a row's columns together.</p>`,
      followups: [
        "What happens to compression if you sort by a different column?",
        "How do bitmaps evaluate WHERE a AND b?",
      ],
      pitfalls: [
        "Confusing wide-column stores with column-oriented storage",
        "Promising a fixed compression ratio regardless of the data",
      ],
    },
    {
      id: "q-when-not-columnar",
      q: "When would a column-oriented store be the wrong choice?",
      diff: "easy",
      section: "column-storage",
      a: `<p>Pick a row store if you mostly fetch whole rows or run lots of small transactions (OLTP). Column stores are better when queries <strong>scan many rows but need few columns</strong>.</p>
<ul>
<li><strong>Point lookups of whole rows</strong>, like <code>SELECT * FROM users WHERE id = ?</code>: a row store reads one contiguous record. A column store reads each column file and stitches the row together.</li>
<li><strong>Frequent single-row inserts, updates and deletes</strong>: column files are immutable, compressed and sorted. The engine has to buffer writes and merge them. In ClickHouse, each row-at-a-time insert creates a part. Keep that up and you'll get a "too many parts" error.</li>
<li><strong>Many small concurrent transactions</strong> with strict latency targets, like a checkout or a bank transfer. Row stores with B-trees and mature concurrency control are built for this.</li>
<li><strong>Small datasets</strong>, where a row store such as PostgreSQL is simpler and fast enough. Adding a second system and a pipeline has a real cost.</li>
</ul>
<p>If you need both, use a row store for transactions and feed changes into a column store with change data capture (CDC). Another option is an HTAP engine that keeps both layouts.</p>`,
      followups: [
        "How do a write buffer and bulk merges make single-row inserts tolerable?",
        "Why aren't Cassandra's 'column families' columnar?",
      ],
      pitfalls: [
        "Claiming column stores are always faster",
        "Confusing wide-column (Bigtable-style) databases with column-oriented storage",
      ],
    },

    // --- column-writes-and-cubes ---
    {
      id: "q08",
      q: "How do column stores handle updates efficiently?",
      diff: "hard",
      section: "column-writes-and-cubes",
      a: `<p>Column stores <strong>buffer writes and merge them in bulk</strong> instead of updating in place. Column files are compressed and sorted, and the engine identifies rows by <em>position</em>. Inserting one row in the middle would mean rewriting every column file to keep them aligned. C-Store and Vertica pioneered the standard approach, which borrows from LSM-trees:</p>
<ul>
<li><strong>A write store</strong> in memory takes inserts, updates and deletes cheaply. It can be row- or column-oriented.</li>
<li><strong>A read-optimized store</strong> on disk holds sorted, compressed column files.</li>
<li>When enough writes build up, a background process merges them into new column files. That's LSM compaction applied column by column. Queries read both stores and combine the results. The optimizer handles this for you, so changes are visible to the next query.</li>
</ul>
<p><strong>Modern equivalents</strong>:</p>
<ul>
<li><strong>Vertica</strong> originally had an in-memory write-optimized store (WOS) and an on-disk read-optimized store (ROS), with a Tuple Mover. Later versions load directly into ROS containers and merge those.</li>
<li><strong>ClickHouse</strong> creates an immutable <em>part</em> for each INSERT. Background merges combine parts. Batch thousands of rows into an insert or use async inserts. Tiny, frequent inserts hit the "too many parts" error. Updates and deletes use mutations that rewrite parts. Lightweight deletes mark rows instead.</li>
<li><strong>Lakehouses</strong> such as Iceberg and Delta Lake use immutable Parquet. <em>Copy-on-write</em> rewrites affected files, so writes cost more but reads are fast. <em>Merge-on-read</em> writes delete files for readers to apply. That makes writes cheap but reads slower, and compaction follows.</li>
</ul>`,
      followups: [
        "Why does ClickHouse dislike single-row inserts?",
        "When would you choose merge-on-read over copy-on-write in Iceberg?",
      ],
      pitfalls: [
        "Saying column stores update cells in place",
        "Ignoring that queries must combine the write buffer with the column files",
      ],
    },
    {
      id: "q09",
      q: "What do you gain and what do you pay for with a materialized view?",
      diff: "medium",
      section: "column-writes-and-cubes",
      a: `<p>A <strong>materialized view</strong> stores a query's result on disk as a denormalized copy. Reads become lookups, but you have to keep that copy up to date. A <strong>virtual view</strong> is a saved query the engine expands each time you use it. It's always current, but it doesn't speed up the query.</p>
<ul>
<li><strong>Write cost</strong>: every change to a source table must eventually make it into the view. You can recompute the whole result or update only the affected parts. PostgreSQL recomputes with <code>REFRESH MATERIALIZED VIEW</code> and has supported <code>CONCURRENTLY</code> since 9.4. The upkeep is why materialized views are common in read-heavy warehouses and rare in OLTP.</li>
<li><strong>Staleness</strong>: with periodic refresh, the view lags the data by up to one refresh interval.</li>
<li><strong>Inflexibility</strong>: a view only answers the questions it was built for. A <strong>data cube</strong> is a grid of aggregates over several dimensions. It can't answer "what share of revenue comes from items over $100?" unless price is a dimension.</li>
<li><strong>Aggregate choice</strong>: use <strong>decomposable</strong> aggregates like SUM, COUNT, MIN and MAX. You can combine them across cells to get totals or other summaries. Store SUM and COUNT instead of AVG: averaging averages gives the wrong result. Medians and exact distinct counts don't roll up. Use sketches such as HyperLogLog instead.</li>
</ul>
<p>ClickHouse materialized views work like insert triggers that feed aggregating tables. Druid rolls up data as it comes in. Streaming engines such as Materialize, RisingWave and Flink update views incrementally as events arrive (Chapters 11–12). Keep the raw facts and materialize only the busiest queries.</p>`,
      followups: [
        "Which aggregates can be rolled up from a cube's cells?",
        "How would you keep a view fresh without recomputing it from scratch?",
      ],
      pitfalls: [
        "Storing averages instead of sums and counts",
        "Treating a materialized view as always up to date",
      ],
    },
    {
      id: "q-data-cube-limits",
      q: "Your BI team wants to precompute every dashboard query in an OLAP cube. Which queries will that work for, and which won't it handle?",
      diff: "medium",
      section: "column-writes-and-cubes",
      a: `<p>A cube makes queries on its chosen dimensions instant lookups if the aggregates can be combined across cells. Those are <strong>decomposable aggregates</strong>: SUM, COUNT, MIN and MAX roll up from cells. AVG works if you store SUM and COUNT. "Revenue per store per day" or "units per product per month" reads a few precomputed cells instead of millions of facts.</p>
<p><strong>Where a cube falls short</strong>:</p>
<ul>
<li><strong>Filters on other attributes</strong>: the cube can't answer "sales of items priced over $100" if price isn't a dimension. Making every attribute a dimension makes the cube balloon.</li>
<li><strong>Non-decomposable aggregates</strong>: you can't combine medians, percentiles or exact distinct counts from individual cells. For approximate answers, store sketches such as HyperLogLog or t-digest in each cell.</li>
<li><strong>New questions</strong>: a new dimension or a changed definition means a rebuild.</li>
<li><strong>Size</strong>: the number of cells grows with the <em>product</em> of the number of distinct values in each dimension. With d dimensions there are 2^d group-by combinations: 5 dimensions give you 32.</li>
<li><strong>Refresh cost and staleness</strong>: you have to keep the cube current as facts arrive. Late or corrected facts mean updating old cells.</li>
</ul>
<p>Keep the raw facts in a columnar warehouse. It can handle most ad hoc queries fast enough, so precompute only the busiest dashboard queries. Instead of building a classic MOLAP cube for everything, use rollups and materialized views in ClickHouse or Druid. You can also update views incrementally in a streaming system.</p>`,
      followups: [
        "Why does a 5-dimension cube have 2^5 = 32 group-by combinations?",
        "How would you keep the cube fresh as new facts arrive?",
      ],
      pitfalls: [
        "Assuming cubes can replace raw data",
        "Precomputing averages instead of sums and counts",
      ],
    },
  ],
});
