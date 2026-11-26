// Chapter 2: Data Models and Query Languages
// Authoring guide: docs/AUTHORING.md
DDIA.registerChapter({
  id: "ch2",
  part: 1,
  number: 2,
  title: "Data Models and Query Languages",
  tagline: "Your data model decides which questions are cheap: trees fit documents, joins fit tables, deep connections fit graphs.",
  overview: `<p>Software is built in layers. Your application code works with objects. You represent them in a general-purpose <strong>data model</strong>: relational tables, JSON documents, or a graph of vertices and edges. A storage engine then turns that model into bytes (Chapter 3), and the hardware turns the bytes into physics. This chapter is about the middle layer, the data model, and the query languages built for each one: SQL, MongoDB's query and aggregation languages, MapReduce, Cypher, SPARQL and Datalog. The model matters because it decides which questions take one line of query and which turn into hand-written code.</p>
<p>The central tension is the <strong>shape of relationships</strong>. A résumé is a tree of one-to-many data, so a document can store it as one unit, and reading it is fast because everything sits together (locality). But employers, regions and the people who recommend you are shared by many records (many-to-one and many-to-many). They pull you back toward IDs and joins, which relational databases handle natively. When anything can relate to anything at unknown depth, a graph fits best.</p>
<p>A second tension runs underneath: <strong>who owns the schema and the access paths</strong>. Is the schema enforced by the database when you write, or interpreted by every reader? Are access paths, the routes used to find data, chosen by an optimizer or hard-coded by the programmer?</p>
<p>The ideas build in sequence. We compare the relational and document models, starting with the impedance mismatch (the awkward fit between objects and tables) and locality. Then we hit many-to-one data, where 1970s history repeats itself (IMS and CODASYL, two early database designs) and teaches its lesson: let the system choose access paths. That lesson leads to declarative querying, with MapReduce as an instructive halfway point. Graphs then push relationships to the extreme: property graphs and Cypher, triple-stores and SPARQL, and Datalog's recursive rules. Those rules also explain how SQL's <code>WITH RECURSIVE</code> works. Along the way the models converge. PostgreSQL stores JSON, MongoDB does joins, and SQL:2023 queries graphs.</p>`,

  concepts: [
    // ── why-data-models ─────────────────────────────────────────────
    {
      id: "relational-model",
      term: "Relational model",
      def: `Data organized as <em>relations</em>, which are tables: unordered collections of rows (called tuples) with named columns (called attributes). Nothing is nested and there are no pointers. Relationships are plain values, called foreign keys, resolved at query time with joins. Edgar Codd proposed the model in 1970, and SQL is its dominant query language.`,
      problem: `Navigational databases (IMS, CODASYL) made every query a hand-written traversal along fixed access paths, so every new question meant new code. Codd proposed describing data as plain relations and letting the system work out how to find it. This idea is called data independence.`,
      why: `The model has stayed on top for 40 years because of its <strong>generality</strong> and because it moves the "how" into the database. You get declarative SQL. You get a query optimizer that picks access paths (indexes, join order, algorithms) from statistics. And joins make many-to-one and many-to-many relationships cheap to express. The same model stretched from 1970s payroll and bookings to e-commerce, SaaS and social networks. Two things are often wrongly credited to it. ACID transactions belong to transactional implementations (<a href="#/ch7/learn/acid-unpacked">Chapter 7</a>), not to the model. And "relational can't scale" described particular products of the late 2000s, not the model: distributed SQL partitions relational data across machines.`,
      ex: `Relational databases include PostgreSQL, MySQL, Oracle, SQL Server and SQLite. Distributed SQL systems include Google Spanner, CockroachDB, YugabyteDB and TiDB. GitHub and Shopify run their core data on MySQL. A bank ledger or an airline booking system is the textbook relational workload: shared entities, constraints and multi-row updates.`,
      section: "why-data-models",
    },
    {
      id: "nosql",
      term: "NoSQL",
      def: `An umbrella name for non-relational databases: key-value, wide-column, document and graph stores. It began as a Twitter hashtag for a 2009 meetup on open-source, distributed, non-relational databases, and was later reinterpreted as "Not Only SQL". It names a movement, not one technology.`,
      problem: `By the late 2000s, web companies were running into four limits. They needed datasets and write throughput that no single machine could handle. They wanted to change schemas faster. Some of their queries, over documents and graphs, fit SQL awkwardly. And they wanted cheaper open-source software than the commercial relational databases offered.`,
      why: `Four things drove it. First, scalability beyond what relational products easily offered, especially very large datasets or very high write throughput. Second, a preference for free, open-source software. Third, specialized query operations that the relational model supports poorly. Fourth, frustration with restrictive schemas and a wish for a more dynamic, expressive model. The stores under the label share little else: Redis, Cassandra, MongoDB and Neo4j solve different problems. Since then, relational systems have absorbed several of these drivers (JSON columns, distributed SQL), and NoSQL systems have added SQL-like languages, joins and transactions. So "NoSQL means scale" and "NoSQL means no schema" are both myths.`,
      ex: `Google's Bigtable paper (OSDI 2006) and Amazon's Dynamo paper (SOSP 2007) inspired HBase, Cassandra, Riak and Voldemort. MongoDB's first release came in 2009. The meetup was held in San Francisco in June 2009. Its organizer is widely reported to be Johan Oskarsson.`,
      section: "why-data-models",
    },
    {
      id: "polyglot-persistence",
      term: "Polyglot persistence",
      def: `Using several data stores in one application, each chosen for the access pattern it serves. For example: PostgreSQL for orders, Elasticsearch for search, Redis for sessions and a graph store for recommendations.`,
      problem: `No single data model is best for every access pattern. Forcing one store to do everything gives you awkward code or poor performance.`,
      why: `Each store makes a different question cheap. The price is <strong>operational</strong>: every system needs backups, monitoring, upgrades and someone on call who knows it. There is also a <strong>consistency</strong> price, because the same fact now lives in several places. The fix is to make one store the source of truth and derive the others from its change stream. That means change data capture or an event log (<a href="#/ch11/learn/change-data-capture">Chapter 11</a>). Derived data is covered in <a href="#/ch12/learn/data-integration">Chapter 12</a>. Don't do dual writes from application code: they race and can fail halfway. For moderate needs, a multi-model database such as PostgreSQL (with jsonb, full-text search and pgvector) can postpone the extra systems.`,
      ex: `Picture an e-commerce stack. PostgreSQL holds orders and inventory, and Elasticsearch or OpenSearch handles product search and facets. Redis keeps sessions and carts. A graph store or a precomputed table powers "customers also bought", while Parquet files on object storage serve analytics. Debezium reads PostgreSQL's write-ahead log and publishes the changes to Kafka, and the search index is kept current from there.`,
      section: "why-data-models",
    },

    // ── impedance-mismatch ─────────────────────────────────────────────
    {
      id: "object-relational-impedance-mismatch",
      term: "Object-relational impedance mismatch",
      def: `The translation cost between how application code holds data and how relational tables store it. Code has objects with nested collections, references and inheritance, while tables have flat rows linked by key values. The mismatch shows up in three places. <em>Shape</em>: nested collections vs flat rows. <em>Identity</em>: object references vs primary keys. <em>Navigation</em>: following a pointer vs performing a join. ORMs (object-relational mappers) such as Hibernate and Active Record generate the translation code, but they can't make the differences disappear.`,
      problem: `Application objects are nested graphs of collections and references, while tables are flat. So every crossing of that boundary needs translation code: shredding the object into rows on write and reassembling it on read.`,
      why: `ORMs leak, and the leaks cause classic performance bugs, most famously <strong>N+1 queries</strong>. N+1 comes from ORM lazy loading, not from SQL. One join, eager loading (Rails <code>includes</code>/<code>preload</code>, JPA fetch joins or entity graphs) or batching fetches the same data in a few queries. Documents remove the mismatch only for tree-shaped data. Once objects reference shared entities, the mismatch returns as application-side joins or duplicated copies.`,
      ex: `A profile page lists 12 positions, each showing its company. With lazy loading the ORM issues 1 query for the user, 1 for the positions collection, and then 1 per position for its company. That's 1 + 1 + 12 = <strong>14 queries</strong>. Eager loading takes 2–3 queries, and one SQL join takes 1. The Rails gem Bullet flags N+1 patterns in development. GraphQL's DataLoader batches the same pattern in resolvers.`,
      section: "impedance-mismatch",
    },
    {
      id: "document-model",
      term: "Document model",
      def: `Records stored as self-contained documents, in JSON or a binary encoding such as MongoDB's BSON. Each document is a tree: one-to-many relationships are nested inside the parent as arrays and sub-objects. You address a document by its ID and usually read and write it as a unit. Documents in one collection need not share a structure.`,
      problem: `Tree-shaped objects, like a résumé with its positions, schools and contact details, had to be shredded into many tables and reassembled with joins or an ORM.`,
      why: `It wins when data is <strong>one-to-many and loaded together</strong>. One read fetches the whole tree, which is locality. The stored shape matches your application objects, and the structure can evolve on read. It loses on many-to-one and many-to-many data, because shared entities need references and joins, or copies that drift apart. A document is also a poor fit when you only need small parts of a large one. Modern document databases aren't the 2010 caricature, though. They have secondary indexes, including multikey indexes on arrays. They have joins with <code>$lookup</code>. And they have multi-document transactions (MongoDB 4.0+), at extra cost.`,
      ex: `Document databases include MongoDB, CouchDB/Couchbase and Google Firestore. Amazon DynamoDB is primarily key-value, with document support. PostgreSQL <code>jsonb</code> is a relational/document hybrid. Natural fits are a CMS article with its content blocks, a product listing with variant details, a user's settings and an event payload.`,
      section: "impedance-mismatch",
    },

    // ── many-to-one ─────────────────────────────────────────────
    {
      id: "many-to-one-many-to-many",
      term: "Many-to-one / many-to-many",
      def: `Three relationship shapes. <strong>One-to-many</strong>: a parent owns several children that belong only to it, like a user's positions. It fits a tree, so embedding works. <strong>Many-to-one</strong>: many records refer to one shared entity, like many users in one region or many positions at one company. <strong>Many-to-many</strong>: both sides have many, like users ↔ groups or users recommending users. The last two don't fit a tree. Relational databases use foreign keys and joins. A document database has three options: store references and join in the application, join in the database (<code>$lookup</code>), or copy the shared data into each document.`,
      problem: `Human-meaningful values like regions, employers and industries are shared by many records and change over time. Stored as free text in every record, they drift into inconsistent spellings and become ambiguous. Every rename turns into a hunt for copies.`,
      why: `Store an ID that points to one canonical record and you get five things. Spelling stays consistent. There's no ambiguity (which Springfield?). Updates happen in one place. Localization is easy, since you translate the list once. And search improves, because you record once that Seattle is in Washington. Data also gets more connected as products grow. Employers become company pages with logos, and users start recommending each other. That is the moment the tree breaks and joins come back. So many-to-one and many-to-many are the classic signal to stay relational, or to plan for joins in the document store.`,
      ex: `Sign-up forms offer a dropdown or autocomplete for region and industry, so the profile stores an ID, not free text. Wikidata gives every entity a language-independent ID, with labels in many languages. Q42 is Douglas Adams. When Facebook, Inc. renamed itself Meta Platforms (October 2021), a profile storing an employer ID showed the new name on its next read. A profile storing the string "Facebook" had to be rewritten.`,
      section: "many-to-one",
    },
    {
      id: "normalization",
      term: "Normalization",
      def: `Storing each fact exactly once and referring to it by ID everywhere else, so rows hold <code>region_id</code> instead of "Greater Seattle Area" repeated in every row. Formal normal forms (1NF through BCNF) exist. The working rule is: if a human-meaningful value is duplicated where it could live in one place, the schema isn't normalized.`,
      problem: `Copies of the same fact drift apart (these are called update anomalies), and a rename must touch every copy.`,
      why: `An ID has no meaning to humans, so it never needs to change. The name it points to changes in one atomic write, and every reader sees the new name. The price is that reads must join. Normalization <em>requires</em> joins on read, rather than merely "enabling" them. It's the right default for operational data, where shared facts must stay correct.`,
      ex: `An orders table stores <code>customer_id</code> and <code>product_id</code>, so fixing a customer's email or renaming a product is one UPDATE. Contrast that with a deliberate snapshot. An order line keeps the <em>price at purchase time</em>, because that is a different fact and must not change when the catalog does.`,
      section: "many-to-one",
    },
    {
      id: "denormalization",
      term: "Denormalization",
      def: `Deliberately storing copies of data, usually a display field such as a company name next to its ID, so reads avoid a join or a second lookup.`,
      problem: `Joins at read time cost latency. That's worse when the related data sits on other partitions, or when the store has no joins at all (Cassandra's CQL, DynamoDB).`,
      why: `You pay in write fan-out, storage and staleness, and you get faster reads. A denormalized copy is <strong>derived data</strong>, which makes it a cache. It needs one owner and an update path, such as change data capture or a stream consumer (<a href="#/ch11/learn/change-data-capture">Chapter 11</a>), or a materialized view (<a href="#/ch12/learn/unbundling-databases">Chapter 12</a>). It also needs an accepted staleness window. And if copies must change together, it needs a transaction (<a href="#/ch7/learn/why-transactions">Chapter 7</a>). Copy only fields that rarely change and are used only for display. And try an index, a cache or a materialized view first.`,
      ex: `MongoDB's "extended reference" pattern stores <code>{org_id, name}</code> in each position. Cassandra's query-first modeling keeps one table per query, with the same data duplicated across tables. DynamoDB single-table design stores items that are read together under one partition key, so one Query returns a pre-joined item collection.`,
      section: "many-to-one",
    },
    {
      id: "application-side-join",
      term: "Application-side join",
      def: `Resolving references (IDs) in application code by issuing follow-up queries, instead of letting the database join.`,
      problem: `Document databases with weak join support still hold many-to-one and many-to-many data. Someone has to look up the referenced records, so the work moves into the application. That means more round trips and more code.`,
      why: `It's the relational join moved into your app, without the optimizer. You choose the strategy, and it's often a naive loop that reproduces N+1. Each step adds a round trip. And the queries see no consistent snapshot unless they run in a transaction. You can reduce the pain in three ways. Batch the lookup, with one <code>$in</code> query for all the IDs. Cache small reference lists in memory. Or use the database's own join (<code>$lookup</code>).`,
      ex: `Load a profile whose positions hold <code>org_id: o1</code> and <code>org_id: o2</code>. Then fetch both orgs with one <code>find({_id: {$in: [o1, o2]}})</code>. That's 2 round trips instead of 1 join. GraphQL resolvers do the same, with DataLoader batching the per-item lookups.`,
      section: "many-to-one",
    },

    // ── repeating-history ─────────────────────────────────────────────
    {
      id: "hierarchical-model",
      term: "Hierarchical model (IMS)",
      def: `IBM IMS's 1960s data model: records nested in a tree, each record with exactly one parent. Structurally much like a JSON document.`,
      problem: `Early business systems needed to store nested one-to-many data efficiently. IMS was developed for stock-keeping in the Apollo space program. The tree later struggled with many-to-many relationships, and it had no joins.`,
      why: `It was excellent for one-to-many data on 1960s and 1970s hardware. But with one parent per record, anything shared has to be duplicated or cross-referenced by hand. Think of a part used in many assemblies, or a course taken by many students. Document databases repeat exactly this nesting, which is why they inherit the same weakness with shared entities.`,
      ex: `IBM IMS, first released commercially in 1968, is still sold and supported for mainframe customers such as banks and insurers. A JSON profile with nested positions is, structurally, an IMS record tree.`,
      section: "repeating-history",
    },
    {
      id: "codasyl-network-model",
      term: "CODASYL / network model",
      def: `The network model, standardized around the turn of the 1970s by the CODASYL committee (Conference on Data Systems Languages). Records are connected by pointer-like links, organized as owner/member <em>sets</em> (an owner record linked to its member records), so a record can have several parents. A program reaches a record only by navigating an <strong>access path</strong>, a route it follows link by link. It starts at a root record and moves a cursor along chains of links, for example "get next member of this set". The system tracks each program's current position, called "currency".`,
      problem: `IMS's tree couldn't represent many-to-many relationships. The network model generalized it by letting a record have several parents. For example, one "Greater Seattle Area" record could be linked to every user who lives there.`,
      why: `It fixed sharing but kept hand navigation. Queries were concise and fast along paths that existed. But a new question or a schema change meant rewriting navigation code. With several paths to the same record, the programmer had to track them all mentally. Document databases repeat IMS's nesting, <em>not</em> CODASYL's pointers. Like relational databases, they refer to other records by an ID that is resolved at read time. Graph databases resemble CODASYL superficially but differ in four ways. Any vertex can link to any other. You can reach a vertex directly by ID or index. Edges are unordered. And queries are declarative.`,
      ex: `Charles Bachman's Integrated Data Store (IDS) at General Electric influenced the standard. His 1973 Turing Award lecture was titled "The Programmer as Navigator". IDMS was a widely used CODASYL-style database on mainframes.`,
      section: "repeating-history",
    },
    {
      id: "access-path",
      term: "Access path",
      def: `The route taken through the data to reach a record. In CODASYL, the programmer chose and hand-coded it as a chain of pointer links. In relational systems the query optimizer chooses it automatically, for example which index to use and in which order to join.`,
      problem: `Someone must decide how to find the data. When it's the programmer, every new query or schema change means rewriting navigation code.`,
      why: `<strong>Who chooses the access path</strong> is the deepest lesson of the chapter. In a relational database, creating an index adds a new access path. Existing queries start using it whenever the optimizer estimates it's cheaper, with no application change. Building a general-purpose optimizer took decades of research, but it's built once and every application benefits.`,
      ex: `CODASYL style: find the customer record, then repeatedly "get next order in this customer's orders set". Relational style: one <code>SELECT ... JOIN ...</code>. The optimizer then picks an index on <code>orders.customer_id</code>, a hash join or a full scan, and changes its mind as the data grows. IBM's System R optimizer paper (Selinger et al., SIGMOD 1979) was titled "Access Path Selection in a Relational Database Management System".`,
      section: "repeating-history",
    },

    // ── schema-flexibility ─────────────────────────────────────────────
    {
      id: "schema-on-read-vs-schema-on-write",
      term: "Schema-on-read vs schema-on-write",
      def: `With <strong>schema-on-write</strong>, as in relational databases, the schema is explicit and the database rejects writes that don't conform. With <strong>schema-on-read</strong>, as in most document stores, the structure is implicit and each reader interprets whatever shapes were written. It's like static (compile-time) versus dynamic (run-time) type checking.`,
      problem: `Schemas change, and someone has to deal with the old data: either a migration at write time or handling code in every reader at read time.`,
      why: `Schema-on-read makes change cheap. It suits heterogeneous data, such as many object types or structure dictated by external systems like webhook payloads. But every reader inherits every shape ever written, and typos surface late and far from their cause. Schema-on-write catches errors at the writer and documents the structure in one place. The cost is migrations. Both guarantee structure, not meaning: renaming or repurposing a field still breaks old readers. "Schemaless" means the schema is implicit, not absent. The gap has narrowed from both sides, with MongoDB's <code>$jsonSchema</code> validators and JSON columns in SQL.`,
      ex: `Say you split <code>name</code> into <code>first_name</code> and <code>last_name</code>. In a document store, you start writing the new shape, and readers carry code like <code>if (!u.first_name) u.first_name = u.name.split(' ')[0]</code>. In a relational database, you run <code>ALTER TABLE users ADD COLUMN first_name text</code>. That is usually metadata-only. PostgreSQL does it for nullable columns, and since PostgreSQL 11 for columns with a non-volatile default too. MySQL does it with <code>ALGORITHM=INSTANT</code> since 8.0.12, when the column is appended. The <code>UPDATE</code> backfill rewrites every row, and it is the slow part everywhere. MySQL historically rebuilt the whole table for many ALTERs. That's why online schema-change tools exist, such as Percona's pt-online-schema-change and GitHub's gh-ost.`,
      section: "schema-flexibility",
    },

    // ── locality-and-convergence ─────────────────────────────────────────────
    {
      id: "data-locality",
      term: "Data locality",
      def: `Storing data that is read together physically together, so a single lookup fetches it. Examples are a whole document as one contiguous value, or interleaved parent and child rows. This is storage locality. Don't confuse it with <a href="#/ch10/concepts/data-locality">Chapter 10's data locality</a>, which means moving computation to the machine that holds the data.`,
      problem: `Assembling one logical object from rows spread across several tables costs multiple index lookups and disk seeks.`,
      why: `Locality is a bet that you read and write the unit as a whole. The database usually loads the entire document even to read one field. An update usually rewrites the entire document, and only changes that keep the encoded size are easy to do in place. So keep documents small, and never let them grow without bound. The same trade-off shows up inside relational databases. Locality isn't unique to documents.`,
      ex: `Google Spanner's <code>INTERLEAVE IN PARENT</code> stores a singer's album rows next to the singer row. Oracle's multi-table index clusters and Bigtable/HBase column families also group data that is read together. Locality has costs too. PostgreSQL moves values over roughly 2 kB out of line and compresses them (TOAST). So reading one key of a large <code>jsonb</code> value fetches and decompresses all of it. And if you append every click to a MongoDB user document, each profile read drags the whole history along, and you eventually hit the 16 MB document limit.`,
      section: "locality-and-convergence",
    },
    {
      id: "shredding",
      term: "Shredding",
      def: `Splitting a document-like (tree-shaped) structure into rows across several tables, as a normalized relational schema does.`,
      problem: `Relational tables are flat, so nested one-to-many data must be broken apart to be stored. That complicates schemas and code when the data is always used as a whole.`,
      why: `It's the book's test for whether the document model is natural. If your data is a tree of one-to-many relationships that is usually loaded whole, shredding buys you awkward schemas and needless reassembly code. If parts of it are queried across records, shredding is exactly right. Hybrid schemas split the difference. Use columns for what you filter, join and constrain, and a JSON column for the rest.`,
      ex: `A profile becomes <code>users</code>, <code>positions</code>, <code>education</code> and <code>contact_info</code>, each keyed by <code>user_id</code>. Saving touches four tables, and loading needs a four-way join or four queries. Order line items, by contrast, deserve their own table, because "sales per product" queries cut across orders.`,
      section: "locality-and-convergence",
    },

    // ── declarative-queries ─────────────────────────────────────────────
    {
      id: "declarative-vs-imperative-query",
      term: "Declarative vs imperative query",
      def: `<strong>Imperative</strong> code spells out the steps and their order: loops, conditions, variables. <strong>Declarative</strong> code states the conditions the result must satisfy and how to transform it (filter, sort, group, aggregate), and leaves the algorithm to the system. SQL follows Codd's relational algebra, for example the selection σ<sub>family = 'Sharks'</sub>(animals).`,
      problem: `Imperative access code freezes one strategy. It can't take advantage of new indexes, more cores or storage reorganization. And it may silently depend on the order the records happen to be stored in.`,
      why: `Declarative queries are more concise. They hide implementation details, so the database can get faster without any change to the query. They parallelize, which matters because CPUs now grow by adding cores rather than clock speed. And they survive storage reorganization, because SQL guarantees no order without <code>ORDER BY</code>. Their more limited expressiveness is exactly what gives the optimizer room to work. The cost is less direct control and the occasional surprising plan.`,
      ex: `Compare a <code>getSharks()</code> loop over an array with <code>SELECT * FROM animals WHERE family = 'Sharks'</code>. Here is a second example, from the browser. The CSS rule <code>li.selected &gt; p</code> stays correct when the class moves, and it speeds up when browsers improve. JavaScript that walks the DOM and sets styles has to undo them by hand. It must also be rewritten to use newer APIs such as <code>querySelectorAll</code>. React applies the same idea to UIs. PostgreSQL 9.6's parallel query sped up existing SQL with no text changes.`,
      section: "declarative-queries",
    },
    {
      id: "query-optimizer",
      term: "Query optimizer",
      def: `The database component that turns a declarative query into an execution plan. It chooses indexes, join order, algorithms and parallelism, typically by estimating costs from statistics.`,
      problem: `Without it, programmers hand-code access paths, and no application benefits from a new index, more cores or a storage reorganization until its code is rewritten.`,
      why: `It's hard to build, with decades of work since System R's cost-based optimizer (1979). But it's built once for every application. It's also statistical. An index is used only when the estimates say it's cheaper, so for a predicate matching a quarter of the table, a sequential or bitmap scan often wins. Wrong estimates produce bad plans. Typical causes are stale statistics, skew and correlated columns. <code>EXPLAIN ANALYZE</code> shows the optimizer's choices, and hints and plan pinning are the escape hatches.`,
      ex: `After <code>CREATE INDEX ON animals (family)</code>, the same shark query switches from a sequential scan to an index scan when sharks are rare. On a large table, PostgreSQL may choose a Gather over a Parallel Seq Scan. Spark SQL's Catalyst optimizer pushes filters down into the data source. Hand-written RDD code doesn't get that automatically.`,
      section: "declarative-queries",
    },

    // ── mapreduce-querying ─────────────────────────────────────────────
    {
      id: "mapreduce-querying",
      term: "MapReduce querying",
      def: `A programming model in which you supply two functions. <em>Map</em> is called once per input record and emits key-value pairs. <em>Reduce</em> is called once per key, with all the values emitted for that key, and combines them. In MongoDB's <code>mapReduce</code>, a declarative filter runs first. Then map reads the document via <code>this</code> and calls <code>emit()</code>, and the results go to an output collection.`,
      problem: `Document stores without SQL needed a way to run aggregations over many documents spread across many machines.`,
      why: `It sits between imperative and declarative. You write arbitrary code, but the framework controls execution. That only works because map and reduce must be <strong>pure</strong>. They use only their input, with no queries and no side effects. That way they can run on any node, in any order, and be re-run after failures. Reduce may also be applied again to its own outputs (re-reduce). So it must return the same type it receives, and it must be associative and commutative. Averaging averages is the classic bug. There's a usability cost too: two coordinated functions are harder to write than a GROUP BY, and the optimizer can't see inside them. MongoDB added the aggregation pipeline in 2.2 and deprecated map-reduce in 5.0 (2021). MapReduce as a distributed batch engine is the subject of <a href="#/ch10/learn/mapreduce-and-hdfs">Chapter 10</a>.`,
      ex: `Take monthly shark sightings. The filter is <code>{family: 'Sharks'}</code>. Map emits <code>('1995-12', numAnimals)</code>. Reduce sums the values, so key <code>'1995-12'</code> with values [3, 4, 1, 2] becomes 10. CouchDB views are JavaScript map functions, with an optional reduce, whose results are kept in an incrementally updated B-tree index. Hive compiled SQL-like HiveQL into Hadoop MapReduce jobs.`,
      section: "mapreduce-querying",
    },
    {
      id: "aggregation-pipeline",
      term: "Aggregation pipeline",
      def: `MongoDB's declarative, JSON-based query language, made of chained stages such as <code>$match</code>, <code>$group</code>, <code>$sort</code> and <code>$lookup</code>. It was added in 2.2 (2012) and is now the recommended replacement for mapReduce.`,
      problem: `Writing two coordinated JavaScript functions for every aggregation was verbose and error-prone. It also gave the database little room to optimize.`,
      why: `The database can see each stage, so it can optimize. It can move a <code>$match</code> earlier so the match can use an index, and it can coalesce <code>$sort</code> with a following <code>$limit</code>. The pipeline covers much of SQL's SELECT/WHERE/GROUP BY territory. It later gained joins with <code>$lookup</code> in 3.2 and recursive lookups with <code>$graphLookup</code> in 3.4. In effect, a NoSQL system reinvented SQL in JSON form. Couchbase's N1QL (SQL++) is another example of the same convergence.`,
      ex: `Monthly shark totals: <code>[{$match: {family: 'Sharks'}}, {$group: {_id: {year: {$year: '$observedAt'}, month: {$month: '$observedAt'}}, totalAnimals: {$sum: '$numAnimals'}}}]</code>.`,
      section: "mapreduce-querying",
    },

    // ── property-graphs ─────────────────────────────────────────────
    {
      id: "graph-model",
      term: "Graph model",
      def: `Data as <strong>vertices</strong> (nodes, entities) and <strong>edges</strong> (relationships). There are two main flavors. The <strong>property graph</strong> is used by Neo4j and Amazon Neptune, and queried with Cypher/GQL or Gremlin. The <strong>triple-store</strong> is built on RDF and queried with SPARQL. Datalog is a logic-based way to query the same kind of data.`,
      problem: `Highly many-to-many data with variable-depth relationships needs ever more join tables and recursive SQL.`,
      why: `Relationships are first-class. Any vertex can link to any other, with no schema restricting which. One graph can hold many kinds of entities and relationships, distinguished by labels. And queries can follow an <strong>unknown number of hops</strong> (Cypher <code>*0..</code>, SPARQL <code>:within*</code>). That suits data where many-to-many dominates and the questions are about paths: social graphs, fraud rings, network topology, knowledge graphs and road networks. It isn't free. Unbounded traversals on dense graphs get expensive, graphs are hard to partition (Chapter 6), and whole-dataset aggregates are better done elsewhere.`,
      ex: `Facebook's TAO serves one graph of typed objects and associations: people, posts, check-ins and comments. Its 2013 paper reports about a billion reads per second. For the 2016 Panama Papers, ICIJ journalists loaded the entities from 11.5 million leaked documents into Neo4j and explored ownership chains with Linkurious. Google's Knowledge Graph (2012) and the web's link graph (PageRank) are graphs too.`,
      section: "property-graphs",
    },
    {
      id: "property-graph",
      term: "Property graph",
      def: `A graph where vertices and edges both carry data. Each <strong>vertex</strong> has a unique ID, a set of outgoing edges, a set of incoming edges and properties, which are key-value pairs. Each <strong>edge</strong> has a unique ID, a label and properties, plus a tail vertex (where it starts) and a head vertex (where it ends). Edges are directed but can be traversed in both directions. In Neo4j, a node can carry several labels, and each relationship has exactly one type.`,
      problem: `Many kinds of entities and relationships need to live in one graph without a rigid schema, with efficient traversal in both directions.`,
      why: `You can store it relationally as two tables: <code>vertices(vertex_id, properties)</code> and <code>edges(edge_id, tail_vertex, head_vertex, label, properties)</code>. Put indexes on both tail and head. Those two indexes make "who points to me?" as cheap as "whom do I point to?". New kinds of data need no migration. You can add allergen vertices and <code>ALLERGIC_TO</code> edges, then ask which foods are safe. Cypher is the best-known query language. It was created for Neo4j and named after a character in The Matrix. ISO/IEC 39075:2024 standardizes GQL, a Cypher-influenced language. SQL:2023 part 16 adds SQL/PGQ, which queries property-graph views over relational tables.`,
      ex: `Friends of friends: <code>MATCH (a:Person {name: 'Alice'})-[:FRIEND]-&gt;(b)-[:FRIEND]-&gt;(c) WHERE c &lt;&gt; a RETURN DISTINCT c</code>. Bind the start node, or the query scans every person. Systems: Neo4j, Amazon Neptune (Gremlin, openCypher and SPARQL) and JanusGraph.`,
      section: "property-graphs",
    },
    {
      id: "recursive-cte",
      term: "Recursive CTE (WITH RECURSIVE)",
      def: `A SQL common table expression (CTE) that refers to itself. It starts from seed rows and repeatedly adds rows derived from the previous ones, until no new rows appear. It's SQL's way to traverse hierarchies of unknown depth.`,
      problem: `A fixed number of joins follows a fixed number of hops. But real hierarchies have varying and changing depth. Think of city within state within country, org charts and bills of materials.`,
      why: `It's evaluated as a <strong>fixpoint</strong>. The seed query runs once. Then each iteration joins only the rows produced by the previous iteration (PostgreSQL calls this the working table). It stops when an iteration produces nothing. That's semi-naive evaluation, the same mechanism as Datalog's rounds. <code>UNION</code> discards rows already produced, which also ends recursion on cyclic data. <code>UNION ALL</code> doesn't, and can loop forever. PostgreSQL 14 added <code>SEARCH</code> and <code>CYCLE</code> clauses. The result is correct at any depth, but verbose next to Cypher.`,
      ex: `All places within the United States: <code>WITH RECURSIVE in_usa(vertex_id) AS (SELECT vertex_id FROM vertices WHERE properties-&gt;&gt;'name' = 'United States' UNION SELECT e.tail_vertex FROM edges e JOIN in_usa ON e.head_vertex = in_usa.vertex_id WHERE e.label = 'within') SELECT * FROM in_usa</code>. PostgreSQL, MySQL 8.0+ and SQLite write it as <code>WITH RECURSIVE</code>. SQL Server, Oracle (11g R2+) and DB2 omit the keyword. Oracle also has <code>CONNECT BY</code>.`,
      section: "property-graphs",
    },

    // ── triples-and-datalog ─────────────────────────────────────────────
    {
      id: "triple-store-rdf-sparql",
      term: "Triple-store / RDF / SPARQL",
      def: `All data is stored as triples of (subject, predicate, object). The subject is a vertex. The object is either a primitive value, which makes the triple a property, like <code>lucy age 33</code>, or another vertex, which makes it an edge, like <code>lucy marriedTo alain</code>. <strong>RDF</strong>, the Resource Description Framework, is the W3C data model for such triples, and it can be written in formats such as Turtle. <strong>SPARQL</strong>, pronounced "sparkle", is its query language.`,
      problem: `Combining graph data from many independent sources needs a uniform representation and globally unambiguous names.`,
      why: `Properties and edges are the same mechanism, since both are just predicates. So any graph flattens into facts. RDF names predicates, and often subjects, with URIs, such as <code>&lt;http://my-company.example/ns#within&gt;</code>, which <code>PREFIX</code> can shorten. That way one publisher's "within" can't clash with another's when datasets merge. The URI need not resolve to anything. The semantic-web vision was overhyped, but RDF thrives in knowledge graphs and data integration. SPARQL predates Cypher, and Cypher borrowed its pattern matching. SPARQL supports property paths such as <code>:within*</code> for variable-depth traversal. To put properties on an edge, you need reification, an intermediate node, or RDF-star, which is being standardized as part of RDF 1.2.`,
      ex: `Wikidata publishes its knowledge graph as RDF with a public SPARQL endpoint. Its queries routinely use paths like <code>wdt:P31/wdt:P279*</code>, meaning "instance of a subclass of, at any depth". The emigrants query is <code>?person :bornIn/:within* ?us . ?us :name "United States" .</code> Stores: Apache Jena, Virtuoso and Amazon Neptune.`,
      section: "triples-and-datalog",
    },
    {
      id: "datalog",
      term: "Datalog",
      def: `A logic query language, a subset of Prolog, that was studied extensively in the 1980s and gave later query languages a foundation to build on. Data is a set of facts written <code>predicate(subject, object)</code>, such as <code>within(idaho, usa)</code>. That's the same shape as triples. Queries are <strong>rules</strong> of the form <code>Head :- Body</code>, read "Head holds if Body holds". Rules derive new facts, and they can call other rules, including themselves.`,
      problem: `Recursive, reusable query logic, like a transitive "within", is clumsy to restate in every query that needs it.`,
      why: `Rules are named and composable like functions. Recursive logic is defined once and reused in bigger rules. Evaluation applies rules round after round until a round derives nothing new. That point is called a fixpoint. Pure Datalog has no function symbols, so the set of derivable facts is finite and evaluation always terminates. Real engines evaluate predicates in dependency order. They use semi-naive evaluation, where only new facts feed recursive rules. They also use magic-sets rewriting to skip facts the query doesn't need. For a quick one-off lookup, Datalog is clumsier than a single pattern. It pays off when the logic grows complex enough to want named, reusable pieces. Cypher and SPARQL don't descend from it. SQL's <code>WITH RECURSIVE</code> uses the same fixpoint idea.`,
      ex: `Two rules define the recursion: <code>within_recursive(Loc, Name) :- name(Loc, Name).</code> and <code>within_recursive(Loc, Name) :- within(Loc, Via), within_recursive(Via, Name).</code> Then you ask <code>?- migrated(Who, 'United States', 'Europe').</code> The first rule also matches people's names, which is harmless. Datomic uses Datalog as its query language. Cascalog is a Datalog-inspired query language for Hadoop. GitHub's CodeQL queries code with QL, a Datalog-derived language. Soufflé is a Datalog engine for static analysis.`,
      section: "triples-and-datalog",
    },
  ],

  cheatsheet: [
    {
      title: "Relational vs document vs graph",
      type: "table",
      headers: ["Dimension", "Relational", "Document", "Graph"],
      rows: [
        ["Shape", "Flat tables of rows; relationships as foreign-key values", "Self-contained trees (JSON/BSON) addressed by ID", "Vertices and edges, both carrying properties"],
        ["Relationship it handles best", "Many-to-one and many-to-many, via joins", "One-to-many, via embedding", "Many-to-many with variable-depth paths"],
        ["Schema", "Explicit, enforced on write", "On read (implicit); optional validators (<code>$jsonSchema</code>)", "Usually none enforced (some support constraints)"],
        ["Locality", "One object spread over several tables means several lookups (unless rows are interleaved)", "Whole document in one read, and usually one rewrite per update", "Neighbors found through edge indexes; traversal goes hop by hop"],
        ["Many-to-many", "Natural: a join table", "Awkward: ID arrays plus application-side joins, <code>$lookup</code>, or copies", "Native: edges"],
        ["Ad-hoc queries", "Excellent (SQL plus an optimizer)", "Good within a collection (query language, aggregation pipeline, <code>$lookup</code>); weak across collections", "Good for pattern and path queries; weaker for whole-dataset aggregates"],
        ["Query languages", "SQL", "MongoDB query language + aggregation pipeline (map-reduce deprecated)", "Cypher, Gremlin, SPARQL, GQL"],
        ["Typical pitfall", "N+1 queries from an ORM; heavy migrations on huge tables", "Duplicated data drifting; unbounded documents", "Harder to partition; weak at whole-dataset aggregates"],
        ["Best fit", "Business data with shared entities, constraints and cross-record queries", "Tree-shaped records loaded as a unit; heterogeneous records", "Highly connected data whose questions are paths"],
        ["Examples", "PostgreSQL, MySQL, Oracle, SQL Server; Spanner, CockroachDB", "MongoDB, CouchDB/Couchbase, Firestore, DynamoDB (key-value plus document), PostgreSQL jsonb (hybrid)", "Neo4j, Amazon Neptune, JanusGraph; RDF stores (Apache Jena, Virtuoso)"],
      ],
      note: "Most databases are now multi-model to a degree, so choose a model per access pattern rather than a camp.",
    },
    {
      title: "Relationship shapes and where they fit",
      type: "table",
      headers: ["Shape", "Example", "Fits a tree?", "Document model", "Relational model"],
      rows: [
        ["One-to-many", "A user's positions; an order's line items", "Yes", "Embed as an array or sub-object", "Child table with a foreign key; join"],
        ["Many-to-one", "Many users in one region; many positions at one company", "No", "Reference by ID (application-side join or <code>$lookup</code>), or copy the display name", "Foreign key to the shared row; join"],
        ["Many-to-many", "Users ↔ groups; users recommending users", "No", "ID array on the bounded side plus a multikey index, or a memberships collection", "Join table"],
        ["Variable depth", "City within state within country; org chart", "No", "<code>$graphLookup</code>, or loops in application code", "<code>WITH RECURSIVE</code>, or move to a graph model"],
      ],
    },
    {
      title: "Embed vs reference vs normalize",
      type: "table",
      headers: ["", "Embed (copy)", "Reference by ID (document)", "Normalized (SQL)"],
      rows: [
        ["Load one profile", "1 read", "2 round trips (app-side join)", "1 query with a join"],
        ["Rename a shared entity", "Rewrite every copy", "1 write", "1 write"],
        ["Reverse lookup \"who worked at X?\"", "Scan the collection, or add an extra (multikey) index on the copied field", "Scan the collection, or add a multikey index on the ID field", "Index on the foreign key"],
        ["Atomicity of the update", "Spans several documents, so it needs a transaction", "A single document", "A single row"],
        ["Use when", "Owned, bounded, read together", "Shared or growing", "Relationships are many-to-one or many-to-many"],
      ],
      note: "A hybrid is the extended reference: store the ID plus a rarely changing display name, and refresh the name asynchronously. Every copy is a cache. Give it one owner and an update path (change data capture, <a href=\"#/ch11/learn/change-data-capture\">Chapter 11</a>), and decide how stale it may be.",
    },
    {
      title: "Four data models across 50 years",
      type: "table",
      headers: ["", "Hierarchical (IMS, 1968)", "Network (CODASYL, 1970s)", "Relational (Codd, 1970)", "Document (2009 on)"],
      rows: [
        ["Structure", "Tree; every record has exactly one parent", "Records with several parents via owner/member sets", "Flat tables; no nesting", "Tree of nested records"],
        ["Many-to-many", "Duplicate data or hand-resolve references", "Pointer-like links", "Foreign keys plus joins", "IDs plus an application-side join or <code>$lookup</code>, or copies"],
        ["Reaching a record", "Walk down the tree", "Move a cursor along access paths", "Any condition on any column", "By ID, secondary index or query language"],
        ["Who picks the access path", "Programmer", "Programmer", "Query optimizer", "Database (indexes and query planner)"],
        ["New question or schema change", "Restructure and rewrite programs", "Rewrite navigation code", "Add an index; queries keep working", "Write the new shape; readers handle old ones"],
      ],
      note: "Document databases repeat IMS's nesting, not CODASYL's pointers. Like relational databases, they refer to other records by an ID that is resolved at read time.",
    },
    {
      title: "Schema change: name → first_name + last_name",
      type: "table",
      headers: ["", "Relational (schema-on-write)", "Document (schema-on-read)"],
      rows: [
        ["What you run", "<code>ALTER TABLE ... ADD COLUMN</code> plus a batched <code>UPDATE</code> backfill", "Nothing. New writes use the new shape, with an optional backfill job"],
        ["Cost", "The ALTER is usually metadata-only. The backfill rewrites every row. Older MySQL rebuilt the whole table (hence gh-ost and pt-osc, the online schema-change tools)", "Zero up front. Paid by every reader forever, or by an optional backfill"],
        ["Where bad data is caught", "At the writer, immediately", "In some reader, later"],
        ["Optional safety net", "Types, <code>NOT NULL</code>, <code>CHECK</code> constraints", "<code>$jsonSchema</code> validators (MongoDB 3.6+)"],
        ["Reader code", "One shape after the migration", "A branch per historical shape: <code>if (!u.first_name) ...</code>"],
        ["Type-system analogy", "Static (compile-time) checking", "Dynamic (run-time) checking"],
        ["Wins when", "Records share a structure; many independent readers", "Heterogeneous records; structure set by external systems"],
      ],
      note: "Both guarantee structure, not meaning. Renaming or repurposing a field still breaks old readers. That's why expand/contract keeps the old field until every reader has moved.",
    },
    {
      title: "Zero-downtime migration (expand/contract)",
      type: "list",
      items: [
        "<strong>Expand</strong>: add the new nullable column or columns. This is metadata-only in PostgreSQL and INSTANT in MySQL 8.0.12+. On older MySQL, use gh-ost or pt-online-schema-change (pt-osc). Set a short <code>lock_timeout</code>",
        "<strong>Dual-write</strong> the old and new columns from the app. Start the backfill only after the rolling deploy finishes, because old app versions still write only the old column",
        "<strong>Backfill</strong> in small, throttled, resumable batches by key range. Watch replica lag and lock waits. Never run one giant UPDATE",
        "<strong>Read with fallback</strong> to the old column while the backfill runs. This is schema-on-read inside SQL",
        "<strong>Verify, then switch</strong> all reads to the new columns",
        "<strong>Enforce</strong> (PostgreSQL): add <code>CHECK (...) NOT VALID</code>, then run <code>VALIDATE CONSTRAINT</code>, which doesn't block writes",
        "<strong>Contract</strong>: stop writing the old column. Drop it once no reader uses it, including analytics jobs",
      ],
    },
    {
      title: "Locality checklist",
      type: "list",
      items: [
        "Pays off only when you read most of the document most of the time",
        "Reads usually load the whole document, and updates usually rewrite it. Only same-size changes are easy to make in place",
        "Keep documents small. Avoid unbounded arrays such as events, comments and followers. MongoDB caps a document at 16 MB",
        "PostgreSQL moves values over roughly 2 kB out of line and compresses them (TOAST). Reading one key of a big <code>jsonb</code> value fetches and decompresses all of it",
        "Locality without documents: Spanner <code>INTERLEAVE IN PARENT</code>, Oracle multi-table clusters, Bigtable/HBase column families",
        "Columnar storage for analytics (<a href=\"#/ch3/learn/column-storage\">Chapter 3</a>) is a different kind of locality: one column across many rows",
      ],
    },
    {
      title: "Imperative vs declarative query",
      type: "table",
      headers: ["", "Imperative", "Declarative"],
      rows: [
        ["You write", "A step-by-step algorithm (loops, conditions, variables)", "Conditions on the result plus transformations (filter, sort, group)"],
        ["Optimization", "Your responsibility, frozen when the code is written", "The optimizer picks a plan from statistics, and re-picks as data and indexes change"],
        ["New index or more cores", "Ignored until the code is rewritten", "Used automatically when estimated cheaper"],
        ["Parallelism", "Hard: the code fixes an order of operations", "Easy: only the pattern is specified"],
        ["Ordering", "Depends on storage order, often by accident", "No order without <code>ORDER BY</code>, so storage can be reorganized"],
        ["Control", "Full and explicit", "Indirect: <code>EXPLAIN</code>, statistics, indexes, hints"],
        ["Examples", "For-loops over arrays, IMS/CODASYL navigation, manual DOM manipulation", "SQL, CSS selectors, Cypher, SPARQL, Datalog, MongoDB aggregation pipeline"],
        ["In between", "MapReduce: you write map and reduce as code snippets...", "...but the framework decides where, in what order and how often they run"],
      ],
    },
    {
      title: "One query, three languages: monthly shark sightings",
      type: "table",
      headers: ["", "SQL", "MongoDB mapReduce", "Aggregation pipeline"],
      rows: [
        ["Filter", "<code>WHERE family = 'Sharks'</code>", "<code>query: {family: 'Sharks'}</code>, applied before map", "<code>{$match: {family: 'Sharks'}}</code>"],
        ["Group key", "<code>GROUP BY date_trunc('month', observed_at)</code>", "<code>emit(year + '-' + month, ...)</code> inside map", "<code>$group</code> on <code>{$year: ...}</code> and <code>{$month: ...}</code>"],
        ["Aggregate", "<code>sum(num_animals)</code>", "reduce returns <code>Array.sum(values)</code>", "<code>{$sum: '$numAnimals'}</code>"],
        ["What the database can optimize", "The whole query", "Only the filter; map and reduce are opaque code", "Every stage (reorder <code>$match</code>, use indexes)"],
        ["Status", "Standard", "Deprecated in MongoDB 5.0 (2021)", "Recommended since 2.2 (2012)"],
      ],
    },
    {
      title: "MapReduce rules",
      type: "list",
      items: [
        "<code>map(record)</code> emits (key, value) pairs. The values are grouped by key. <code>reduce(key, values)</code> returns one value",
        "<strong>Pure</strong>: use only the input, with no queries and no side effects. Then the system can run them anywhere, in any order, and retry them",
        "<strong>Re-reduce</strong>: reduce may run again on its own outputs. So it must be associative and commutative, and it must return the type it receives",
        "To compute an average, emit <code>{sum, count}</code>, add both, and divide once at the end. Never average averages",
        "Hive compiled HiveQL into MapReduce jobs. Spark SQL does not: it compiles to Spark stages",
        "For MapReduce as a distributed batch engine (shuffle, Hadoop), see <a href=\"#/ch10/learn/mapreduce-and-hdfs\">Chapter 10</a>",
      ],
    },
    {
      title: "Variable-depth traversal",
      type: "table",
      headers: [`<span style="white-space:nowrap">Language</span>`, "Any number of hops", "Notes"],
      rows: [
        [`<span style="white-space:nowrap">Cypher</span>`, "<code>MATCH (a)-[:WITHIN*0..]-&gt;(b)</code>", "Created for Neo4j. One MATCH never traverses the same relationship twice, so <code>*0..</code> terminates on cycles. On dense graphs, bound it (for example <code>*1..4</code>)"],
        [`<span style="white-space:nowrap">SPARQL</span>`, "<code>?x :within* ?y</code> (property path)", "Query language for RDF; predates Cypher"],
        [`<span style="white-space:nowrap">Datalog</span>`, "A recursive rule, evaluated to a fixpoint", "Terminates because the set of derivable facts is finite"],
        [`<span style="white-space:nowrap">SQL</span>`, "<code>WITH RECURSIVE</code>; SQL/PGQ graph patterns since SQL:2023", "<code>UNION</code> ends cycles and <code>UNION ALL</code> doesn't. PostgreSQL 14 added a <code>CYCLE</code> clause. SQL Server, Oracle and DB2 omit the RECURSIVE keyword"],
        [`<span style="white-space:nowrap">Gremlin</span>`, "<code>repeat(out('within')).emit()</code>", "Imperative traversal API (Apache TinkerPop)"],
        [`<span style="white-space:nowrap">GQL</span>`, "Cypher-like path patterns", "ISO/IEC 39075:2024, the first new ISO database query language since SQL"],
      ],
      note: "A query with a fixed number of joins silently misses deeper paths, and misses more every time someone adds a level to the hierarchy.",
    },
    {
      title: "Storing a hierarchy in SQL",
      type: "table",
      headers: ["Representation", "Read subtree", "Insert or move", "Notes"],
      rows: [
        ["Adjacency list (<code>parent_id</code>) plus a recursive CTE", "Any depth via recursion", "Cheap: one row", "Simplest. Index <code>parent_id</code>. Guard against cycles with UNION or a path check"],
        ["Materialized path (<code>'/1/4/9'</code>, as in PostgreSQL ltree)", "Prefix match, fast", "Moving a subtree rewrites every descendant's path", "Easy breadcrumbs and depth"],
        ["Nested sets (<code>lft</code>, <code>rgt</code>)", "Range query, very fast", "Inserts renumber many rows", "Read-mostly trees"],
        ["Closure table (ancestor, descendant, depth)", "One indexed lookup at any depth", "Extra rows per ancestor on insert", "Flexible, but uses the most storage"],
      ],
    },
    {
      title: "Property graph vs RDF triple store",
      type: "table",
      headers: ["", "Property graph", "RDF triple store"],
      rows: [
        ["Unit of data", "Vertex and edge, each with an ID and properties; an edge has one label", "Triple (subject, predicate, object)"],
        ["Properties vs relationships", "Distinct: key-value properties vs edges", "Same mechanism: both are predicates"],
        ["Properties on a relationship", "Native", "Reification, an intermediate node, or RDF-star (RDF 1.2, in progress)"],
        ["Names", "Local IDs", "URIs, so datasets from different publishers merge cleanly"],
        ["Query languages", "Cypher/GQL (declarative), Gremlin (imperative)", "SPARQL, with property paths like <code>:within*</code>"],
        ["Schema and inference", "Optional constraints", "RDFS/OWL vocabularies and inference"],
        ["Pick it for", "Traversal-heavy application data", "Data integration, linked data, knowledge graphs (Wikidata)"],
        ["Systems", "Neo4j, Amazon Neptune, JanusGraph", "Apache Jena, Virtuoso, Amazon Neptune"],
      ],
    },
    {
      title: "Graph databases vs CODASYL: four differences",
      type: "list",
      items: [
        "<strong>Schema</strong>: CODASYL fixed which record type could be nested within which. In a graph, any vertex can connect to any other",
        "<strong>Access</strong>: CODASYL reached records only by traversing an access path. A graph database can fetch a vertex directly by ID or through an index",
        "<strong>Order</strong>: CODASYL children were ordered sets that the database maintained. Graph vertices and edges are unordered, and you sort at query time",
        "<strong>Queries</strong>: CODASYL navigation was imperative and broke when the schema changed. Graph databases have declarative languages (Cypher, SPARQL) as well as imperative APIs",
      ],
    },
    {
      title: "Reading Datalog",
      type: "list",
      items: [
        "Facts: <code>within(idaho, usa).</code> and <code>born_in(lucy, idaho).</code> Lowercase words are constants",
        "Rules: <code>Head :- Body.</code> reads \"Head holds if Body holds\". Commas mean \"and\". Capitalized words are variables",
        "Two rules with the same head mean \"or\". A rule may call itself, which is recursion",
        "Evaluation: apply rules round after round until a round derives nothing new (a fixpoint). Semi-naive evaluation feeds only the new facts into recursive rules",
        "Same idea as SQL's <code>WITH RECURSIVE</code> working table",
      ],
    },
    {
      title: "When to pick each model",
      type: "list",
      items: [
        "<strong>Relational</strong>: you have many entity types that reference each other, with many-to-one and many-to-many relationships. You need constraints and transactions, and you run ad-hoc queries that cut across records",
        "<strong>Document</strong>: each record is a tree that you load and save as a unit. The structure is heterogeneous or defined externally, cross-record references are few, and documents stay bounded",
        "<strong>Graph</strong>: anything can relate to anything, and the questions are paths of unknown depth (social, fraud, network topology, knowledge graphs). Relationship types keep evolving",
        "<strong>Hybrid</strong> (relational plus a JSON column) is often the pragmatic default",
        "<strong>Polyglot persistence</strong> is normal, but every extra store needs a way to stay in sync (change data capture, <a href=\"#/ch11/learn/change-data-capture\">Chapter 11</a>) and an owner on call",
        "Choose by relationship shape and access pattern, not by scale folklore",
      ],
    },
    {
      title: "Red flags in a design review",
      type: "list",
      items: [
        "Embedding mutable shared entities (employer names, product prices, avatars) with no plan for updates",
        "Unbounded arrays inside documents (every comment in the post, every event in the user)",
        "Fixed-depth self-joins for hierarchies",
        "ORM lazy loading inside loops (N+1 queries)",
        "Impure map/reduce functions, or averaging averages",
        "Code that relies on storage order instead of <code>ORDER BY</code>",
        "\"Schemaless\" collections with no reader-side handling of old shapes",
        "Dual writes from application code to keep several stores in sync",
      ],
    },
    {
      title: "Numbers and versions to remember",
      type: "list",
      items: [
        "<strong>16 MB</strong>: MongoDB's maximum document (BSON) size",
        "<strong>~2 kB</strong>: PostgreSQL's TOAST threshold (larger values compressed or moved out of line)",
        "<strong>1 + 1 + N</strong>: lazy-loading queries, one for the user, one for its collection, and one association per element. 12 positions means 14 queries",
        "<strong>4 vs 29</strong>: lines of Cypher vs SQL for the emigrants query, in the book's version",
        "<strong>~1 billion reads/s</strong>: Facebook TAO, per its 2013 paper",
        "<strong>11.5 million</strong>: Panama Papers documents, explored as a Neo4j graph (2016)",
        "<strong>MongoDB</strong>: 2.2 aggregation pipeline · 3.2 <code>$lookup</code> and validation · 3.4 <code>$graphLookup</code> · 3.6 <code>$jsonSchema</code> · 4.0 transactions on replica sets · 4.2 transactions on sharded clusters · 5.0 map-reduce deprecated",
        "<strong>PostgreSQL</strong>: 9.2 json · 9.3 JSON operators · 9.4 jsonb · 9.6 parallel query · 11 fast ADD COLUMN with default · 14 CYCLE/SEARCH",
        "<strong>MySQL</strong>: 5.7 JSON type · 8.0 recursive CTEs · 8.0.12 INSTANT ADD COLUMN (for appended columns; any position since 8.0.29)",
      ],
    },
    {
      title: "Timeline",
      type: "list",
      items: [
        "<strong>1968</strong>: IBM IMS (hierarchical), built for Apollo program stock-keeping",
        "<strong>1970</strong>: Codd's \"A Relational Model of Data for Large Shared Data Banks\"",
        "<strong>Early 1970s</strong>: CODASYL network model; 1973 Bachman's Turing lecture \"The Programmer as Navigator\"",
        "<strong>1979</strong>: System R access-path selection paper (Selinger et al.); Oracle V2",
        "<strong>1986</strong>: first ANSI SQL standard",
        "<strong>2004</strong>: Google's MapReduce paper; <strong>2006–2007</strong>: Bigtable and Dynamo papers",
        "<strong>2009</strong>: the \"NoSQL\" meetup hashtag; MongoDB's first release",
        "<strong>2012</strong>: MongoDB aggregation pipeline; Spanner paper; PostgreSQL json type",
        "<strong>2014</strong>: PostgreSQL jsonb",
        "<strong>2015</strong>: MongoDB <code>$lookup</code>; openCypher; MySQL 5.7 JSON",
        "<strong>2018</strong>: MongoDB multi-document transactions, PostgreSQL 11 fast ADD COLUMN and MySQL INSTANT ADD COLUMN",
        "<strong>2021</strong>: MongoDB deprecates map-reduce",
        "<strong>2023</strong>: SQL/PGQ (SQL:2023 part 16)",
        "<strong>2024</strong>: ISO GQL",
      ],
    },
  ],

  interview: [
    // ── why-data-models ─────────────────────────────────────────────
    {
      id: "q-nosql-families",
      q: "What does \"NoSQL\" actually mean, and how do the main kinds of non-relational database differ?",
      diff: "easy",
      a: `<p><strong>NoSQL names a movement, not a technology.</strong> It began as a Twitter hashtag for a 2009 meetup on open-source, distributed, non-relational databases, and people later reinterpreted it as "Not Only SQL". Four forces drove it. Datasets or write throughput were growing past what the relational products of the time handled easily. There was a preference for open-source software. Some queries fit the relational model awkwardly, like whole documents or deep chains of relationships. And rigid schemas were a frustration. The stores under the label share little beyond not being relational.</p>
<p><strong>The main families</strong>, each making a different access pattern cheap:</p>
<ul>
<li><strong>Key-value</strong> (Redis, Riak; DynamoDB also supports documents): get and put by key, very fast, and not much else. Any other lookup needs an extra index or a scan. Sessions, caches, carts, rate limits.</li>
<li><strong>Document</strong> (MongoDB, Couchbase, Firestore): JSON-like trees addressed by ID, with secondary indexes and a query language. Self-contained records loaded as a unit: profiles, catalogs, CMS pages.</li>
<li><strong>Wide-column</strong> (Bigtable, HBase, Cassandra): rows partitioned by key, with sorted keys or clustering columns that make range scans cheap. Write throughput is very high, but there are no joins, so you design one table per query. Time series, event logs, inboxes.</li>
<li><strong>Graph</strong> (Neo4j, Amazon Neptune): vertices and edges with variable-depth traversal. Social graphs, fraud rings, recommendations, knowledge graphs.</li>
</ul>
<p><strong>Two myths to retire.</strong> "NoSQL scales and SQL doesn't" describes late-2000s products, not models: Spanner, CockroachDB and Vitess-sharded MySQL scale relational data. "NoSQL means no schema" only moves the schema into every reader (schema-on-read). The lines have blurred too. MongoDB has joins and multi-document transactions, Cassandra is queried with the SQL-like CQL, and PostgreSQL stores and indexes JSON.</p>
<p><strong>How to choose:</strong> start from the access patterns and the shape of the relationships, not the label. Default to a store you can operate well, often a relational database, perhaps with a JSON column. Add a specialized one when a measured access pattern needs it, and bring a plan to keep it in sync, such as change data capture (<a href="#/ch11/learn/change-data-capture">Chapter 11</a>).</p>`,
      followups: [
        "Why does Cassandra data modeling start from the queries rather than the entities?",
        "Which of NoSQL's four original drivers still hold today?",
        "When would a key-value store be the wrong choice?",
      ],
      pitfalls: [
        "Treating \"NoSQL\" as a single kind of database",
        "\"NoSQL scales, SQL doesn't\"",
        "\"NoSQL means no schema\"",
      ],
      section: "why-data-models",
    },
    {
      id: "q08",
      q: "Give a scenario where you'd use polyglot persistence.",
      diff: "hard",
      a: `<p><strong>Scenario: an e-commerce marketplace.</strong> Its data has several access patterns, and each store makes a different one cheap:</p>
<ul>
<li><strong>PostgreSQL as the system of record</strong>: orders, payments, inventory, users. Shared entities, many-to-many relationships, constraints (stock can't go negative), multi-row transactions, ad-hoc reporting.</li>
<li><strong>Elasticsearch or OpenSearch</strong>: product search with full-text relevance, typo tolerance and faceted counts, things B-tree indexes do poorly.</li>
<li><strong>Redis</strong>: sessions, carts and rate limits: tiny key-value reads at sub-millisecond latency, data you can afford to rebuild.</li>
<li><strong>A graph store or a precomputed table</strong>: "customers who bought X also bought Y" is a multi-hop question. So are fraud rings: accounts sharing cards, devices or addresses.</li>
<li><strong>Parquet on object storage plus a query engine</strong> (Spark, Trino, BigQuery): years of events scanned column by column for analytics (<a href="#/ch3/learn/column-storage">Chapter 3</a>).</li>
</ul>
<p><strong>The real cost is keeping them in sync.</strong> A product now lives in three places. Dual writes from application code (write PostgreSQL, then Elasticsearch) go wrong in two ways. Two concurrent updates can land in different orders in the two stores. And a crash between the writes leaves them permanently different.</p>
<p>Instead, make one store the source of truth and derive the others from its change stream. That's change data capture, e.g. Debezium reading PostgreSQL's WAL into Kafka, or an event log (<a href="#/ch11/learn/change-data-capture">Chapter 11</a>). The consumers should be idempotent, able to rebuild a derived store from scratch (<a href="#/ch12/learn/reprocessing">Chapter 12</a>). Then measure and accept the lag, e.g. search results a few seconds behind.</p>
<p><strong>And operational cost:</strong> every store needs backups, monitoring, upgrades, security and on-call knowledge. A small team may get years out of one PostgreSQL with jsonb, full-text search and pgvector, adding a specialized store only when a measured access pattern outgrows it.</p>`,
      followups: [
        "How do you keep Elasticsearch in sync with PostgreSQL?",
        "When is one multi-model database better than five specialized ones?",
        "What do users see while the sync pipeline is down, and how do you recover?",
      ],
      pitfalls: [
        "Dual writes from the application to every store",
        "Choosing a store per table, or one store for everything, without tying the choice to access patterns",
        "Ignoring the operational cost of each extra system",
      ],
      section: "why-data-models",
    },

    // ── impedance-mismatch ─────────────────────────────────────────────
    {
      id: "q02",
      q: "What is the object-relational impedance mismatch?",
      diff: "easy",
      a: `<p>It's the translation cost between how application code holds data and how a relational database stores it. Code holds objects with nested collections and references; the database holds flat rows linked by key values. It has three parts:</p>
<ul>
<li><strong>Shape</strong>: a <code>User</code> object holds a list of positions, a list of schools and a contact-info object. Normalized, that's four tables keyed by <code>user_id</code>. Saving shreds the object, and loading reassembles it.</li>
<li><strong>Identity</strong>: objects are identified by references in memory, rows by primary keys. ORMs keep an identity map to reconcile the two.</li>
<li><strong>Navigation</strong>: code follows pointers, like <code>user.positions[0].company</code>. SQL performs joins.</li>
</ul>
<p><strong>ORMs (Hibernate, Active Record, Django) remove boilerplate, not the mismatch.</strong> The classic leak is <strong>N+1 queries</strong>. With lazy loading, a profile with 12 positions issues 1 query for the user and 1 for the positions collection. Then it issues 1 per position for its company: 1 + 1 + 12 = 14 round trips. That's a loading strategy, not a SQL limitation. One join, eager loading (Rails <code>includes</code>, JPA fetch joins or entity graphs) or batching gets the same data in 1–3 queries.</p>
<p><strong>Documents remove the mismatch only for tree-shaped data.</strong> Storing the profile as one JSON document means one read and no mapping layer. But each position's company is shared by many profiles. You either store its ID and join in the application, or copy its name and handle renames. The mismatch comes back in another form.</p>`,
      followups: [
        "How would you detect and fix N+1 queries?",
        "Why doesn't storing the whole object as a JSON text column solve the problem?",
        "How does GraphQL relate to this mismatch?",
      ],
      pitfalls: [
        "\"ORMs eliminate the mismatch\"",
        "Blaming SQL for N+1 queries (it's the ORM's lazy loading)",
        "Claiming documents remove the mismatch for every kind of data",
      ],
      section: "impedance-mismatch",
    },

    // ── many-to-one ─────────────────────────────────────────────
    {
      id: "q04",
      q: "How does a document DB handle a many-to-many relationship like users-to-groups?",
      diff: "medium",
      a: `<p>The relationship doesn't fit a tree, so you decide where the references live and who resolves them. Four options:</p>
<ol>
<li><strong>Array of IDs on one side, plus a multikey index.</strong> Each user stores <code>groupIds: [g1, g7]</code>. "Groups of user u" is one read, and "members of group g" is <code>find({groupIds: g})</code>, served by a multikey index on the array. Rule of thumb: put the array on the <strong>bounded</strong> side, a user's handful of groups. Never put it on the unbounded side. A group's million members would approach MongoDB's 16 MB document limit, and every join or leave would rewrite a huge document.</li>
<li><strong>Arrays on both sides (denormalized).</strong> Fast reads in both directions, but every membership change writes two documents. That's not atomic unless you use a multi-document transaction (MongoDB 4.0+ on replica sets, 4.2+ on sharded clusters), which adds latency and coordination. Without one, a crash between the writes leaves the two sides disagreeing.</li>
<li><strong>Application-side join.</strong> Read the user, then fetch all its groups with one batched <code>{_id: {$in: [...]}}</code> query, not one query per group (that's N+1). Two round trips, more code, no optimizer.</li>
<li><strong>Join in the database.</strong> <code>$lookup</code> in the aggregation pipeline (MongoDB 3.2+) joins users to groups on the server. That's fine for occasional queries, though usually less flexible than a relational join.</li>
</ol>
<p>When the relationship itself carries data (role, joinedAt), a separate <code>memberships</code> collection of <code>{userId, groupId, role}</code> is common. It's a relational join table under another name. If many-to-many relationships dominate the product, that's the signal to keep that part of the data in a relational or graph model.</p>`,
      followups: [
        "Which side do you embed IDs on when one side is unbounded (a group with 1M members)?",
        "How do you show each group's current name on a user's page?",
        "What breaks if the process crashes between the two writes in option 2?",
      ],
      pitfalls: [
        "Storing an unbounded member list inside the group document",
        "Claiming document databases can't do joins or transactions today",
        "Fetching each related document in a loop (N+1)",
      ],
      section: "many-to-one",
    },
    {
      id: "q-embed-or-reference",
      q: "In a document database, how do you decide whether to embed related data or reference it?",
      diff: "medium",
      a: `<p>Decide per relationship, using four questions:</p>
<ul>
<li><strong>Ownership</strong>: does the child belong to exactly one parent, like an order's line items or a user's addresses, or is it shared, like a company or a product? Owned favors embedding; shared favors a reference.</li>
<li><strong>Size and growth</strong>: is the set small and bounded ("one-to-few") or unbounded (comments, events, followers)? An unbounded array makes every read drag the whole history, makes each write rewrite an ever-larger document, and eventually hits MongoDB's 16 MB limit. Unbounded children get their own collection with the parent's ID on each child.</li>
<li><strong>Access pattern</strong>: is it read together with the parent, or updated and queried on its own?</li>
<li><strong>Change rate</strong>: a copied value that changes often (a price, an avatar) means write fan-out and stale copies.</li>
</ul>
<p><strong>Embed</strong> when the data is owned, bounded, read together and rarely updated on its own. Bonus: a single-document write is atomic, so a parent and its embedded children always change together.</p>
<p><strong>Reference</strong> when the data is shared, unbounded, updated independently or queried on its own. Resolve references with one batched follow-up query or <code>$lookup</code>.</p>
<p><strong>Hybrid, the extended-reference pattern</strong>: keep the reference, and also copy a few rarely changing display fields. For example, each position can carry <code>{org_id: 'o1', name: 'Acme Corp'}</code>, so the hot read needs no join. Treat the copy as a cache. Decide who refreshes it (a change stream or background job), how stale it may be, and whether copies that must change together need a multi-document transaction.</p>
<p><strong>Example:</strong> a blog post embeds its tags and an author summary <code>{id, name}</code>. Comments live in their own collection keyed by <code>postId</code>, because they grow without bound and are paginated.</p>`,
      followups: [
        "What happens when an embedded array grows without bound?",
        "How would you keep denormalized copies consistent, and how stale may they be?",
        "How do you answer \"all posts by this author\" if the author is embedded?",
      ],
      pitfalls: [
        "Embedding everything \"because it's NoSQL\"",
        "Forgetting that multi-document updates aren't atomic without a transaction",
        "Copying mutable shared fields with no plan for updating them",
      ],
      section: "many-to-one",
    },
    {
      id: "q-normalize-vs-denormalize",
      q: "What are normalization and denormalization, and when would you deliberately denormalize?",
      diff: "medium",
      a: `<p><strong>Normalization</strong> stores each fact once and refers to it by ID, so a rename is one write and copies can't disagree (no update anomalies). The price is a join or lookup on every read that needs the value. The working rule: don't duplicate human-meaningful values that could live in one place.</p>
<p><strong>If asked for the formal normal forms</strong>, each removes one kind of duplication:</p>
<ul>
<li><strong>1NF</strong>: every column holds one atomic value, with no repeating groups. No comma-separated list of phone numbers in one column.</li>
<li><strong>2NF</strong>: 1NF, and every non-key column depends on the <em>whole</em> key. In <code>order_lines(order_id, product_id, product_name, qty)</code>, <code>product_name</code> depends on <code>product_id</code> alone, so it belongs in <code>products</code>.</li>
<li><strong>3NF</strong>: 2NF, and no non-key column depends on another non-key column. In <code>users(user_id, zip, city)</code>, <code>city</code> follows from <code>zip</code>, so a city rename touches many rows.</li>
<li><strong>BCNF</strong>: a stricter 3NF, in which every column that determines another is a candidate key.</li>
</ul>
<p>The usual summary of 3NF: each non-key column depends on "the key, the whole key, and nothing but the key". A JSON array column deliberately relaxes 1NF, which is fine for owned, one-to-many data read with its parent.</p>
<p><strong>Denormalization</strong> deliberately copies data to make a read cheaper, e.g. the company name stored next to <code>org_id</code> in each position.</p>
<p><strong>When I'd denormalize on purpose:</strong></p>
<ul>
<li>The join is expensive or impossible. The related data sits on other partitions, so every request pays a cross-partition join. Or the store has no joins at all, like Cassandra's one-table-per-query modeling or DynamoDB single-table design.</li>
<li>A hot read path has a tight latency budget and is read far more often than the copied field changes, like a feed item carrying the author's display name.</li>
<li>Analytics, where star schemas trade update cost for scan speed (<a href="#/ch3/learn/oltp-vs-olap">Chapter 3</a>).</li>
</ul>
<p><strong>How to do it safely:</strong></p>
<ul>
<li>Copy only fields that rarely change or may be briefly stale, and keep the ID next to the copy so you can always go back to the source.</li>
<li>Treat every copy as <strong>derived data</strong> with one owner and one update path. That's change data capture or a stream consumer (<a href="#/ch11/learn/change-data-capture">Chapter 11</a>), or a materialized view maintained by the database.</li>
<li>Decide the acceptable staleness, and use a transaction when copies must change together (<a href="#/ch7/learn/why-transactions">Chapter 7</a>).</li>
<li>Try cheaper fixes first: an index, a cache, a materialized view.</li>
</ul>
<p>Don't confuse a copy with a snapshot. An order line storing the price at purchase time isn't denormalization. It's a different fact, and it must not change when the catalog does.</p>`,
      followups: [
        "Who updates the copies, and what happens if that job dies halfway?",
        "How is a materialized view different from denormalizing in application code?",
        "Give an example of a 3NF violation and the anomaly it causes.",
      ],
      pitfalls: [
        "Treating denormalization as free speed with no plan for keeping copies in sync",
        "Claiming normalization is always right, or always slow",
      ],
      section: "many-to-one",
    },
    {
      id: "q-design-profile-model",
      q: "Design the storage for a professional-network profile: positions, schools, skills, endorsements, company pages, recommendations and 'people you may know'. Which data model(s) would you use, and why?",
      diff: "hard",
      a: `<p><strong>Split the data by relationship shape</strong>, because one product holds differently shaped data:</p>
<ul>
<li><strong>Profile core</strong> (name, headline, summary, positions, education, contact info): a tree of one-to-many data owned by one user and loaded as a unit. Store it as a document, or as a relational row with a JSON column. One read renders the page.</li>
<li><strong>Companies, schools, skills</strong>: shared entities with their own pages (logo, followers, posts), so many-to-one. Positions store <code>org_id</code>, never a free-text name. Optionally copy the display name next to the ID for the hot profile read and refresh copies asynchronously.</li>
<li><strong>Endorsements and recommendations</strong>: many-to-many between users, and each must show the author's <em>current</em> name and photo. Store them as rows in a join table (<code>author_id, recipient_id, text, created_at</code>) or as graph edges, never as embedded copies of the author.</li>
<li><strong>Connections and "people you may know"</strong>: a graph. Second- and third-degree candidates are multi-hop traversals. Run them in a graph store, or precompute candidates offline with a batch job (<a href="#/ch10/learn/batch-outputs">Chapter 10</a>) and serve them from a key-value store keyed by user.</li>
<li><strong>Search</strong> ("engineers in Seattle who know Kafka"): an inverted index (Elasticsearch/OpenSearch) built from the other stores.</li>
</ul>
<p><strong>Keep the stores consistent:</strong> give each entity one source of truth, and feed the derived stores by change data capture (CDC, <a href="#/ch11/learn/change-data-capture">Chapter 11</a>), not dual writes.</p>
<p><strong>Walk the critical paths:</strong></p>
<ul>
<li><em>Read a profile</em>: 1 document read and 1 batched lookup of the referenced orgs and schools (or their cached copies). A third query fetches the recommendations, joined to their authors' current names and photos.</li>
<li><em>Company rename</em> (Facebook becoming Meta in 2021 is a real case): 1 row update. Reads that go through the ID show the new name immediately. Cached copies and the search index converge as the CDC consumer rewrites them, typically within seconds to minutes.</li>
<li><em>"Who worked at Acme?"</em>: an index on <code>positions.org_id</code> (a multikey index if positions are embedded).</li>
</ul>`,
      followups: [
        "A company renames itself. What exactly has to change in your design, and how long until every profile shows the new name?",
        "How do you show each recommender's current photo on every recommendation they wrote?",
        "How would you compute second-degree connections for hundreds of millions of members?",
      ],
      pitfalls: [
        "Embedding company names everywhere without a plan for renames",
        "Picking a single database for everything (or a different database for every table) without tying the choice to access patterns",
        "Running multi-hop graph queries as ad-hoc self-joins on the OLTP database",
      ],
      section: "many-to-one",
    },

    // ── repeating-history ─────────────────────────────────────────────
    {
      id: "q-history-repeating",
      q: "Some people argue that document databases repeat the mistakes of IMS. Do you agree?",
      diff: "hard",
      a: `<p><strong>Partly, and the true part is instructive.</strong></p>
<p><strong>Similarities with IMS (1968):</strong></p>
<ul>
<li>Both store nested one-to-many records: an IMS record tree and a JSON document are structurally alike, and both shine when data is a tree read as a unit.</li>
<li>Both find many-to-many awkward: a record with two parents must be duplicated or referenced by hand.</li>
<li>Early document stores lacked joins, pushing developers into duplication or application-side joins, just as IMS did.</li>
</ul>
<p><strong>Differences:</strong></p>
<ul>
<li>Document databases refer to other records by a unique ID resolved at read time (like a foreign key), not by pointers you navigate (CODASYL style). That's the same mechanism relational databases use.</li>
<li>They have secondary indexes and query languages, so the system, not the programmer, chooses the access path. Nobody walks a cursor.</li>
<li>Modern versions closed many gaps: <code>$lookup</code> arrived in 3.2, <code>$graphLookup</code> in 3.4, <code>$jsonSchema</code> validation in 3.6, and multi-document transactions in 4.0/4.2.</li>
</ul>
<p><strong>The lasting lesson of the 1970s</strong> isn't "tables good, trees bad". It's two things. The system should choose access paths, through declarative queries plus an optimizer. And the model should follow the shape of the relationships: documents for the tree-shaped parts, joins (relational or <code>$lookup</code>) once many-to-one and many-to-many data grows. Stonebraker and Hellerstein's essay "What Goes Around Comes Around" (2005) makes the broader case: data-model proposals keep cycling back to old ideas.</p>`,
      followups: [
        "What did the relational optimizer give programmers that CODASYL didn't?",
        "In what four ways does a graph database differ from CODASYL?",
      ],
      pitfalls: [
        "Tribalism (\"NoSQL is bad\" / \"SQL is old\")",
        "Confusing the hierarchical (IMS) and network (CODASYL) models",
      ],
      section: "repeating-history",
    },

    // ── schema-flexibility ─────────────────────────────────────────────
    {
      id: "q03",
      q: "What do schema-on-read and schema-on-write mean, and what tradeoffs do they imply?",
      diff: "medium",
      a: `<p><strong>Schema-on-write</strong> (relational): the schema is explicit and the database rejects writes that don't conform. <strong>Schema-on-read</strong> (most document stores): the structure is implicit and interpreted by whoever reads the data. The analogy is static vs dynamic type checking.</p>
<p><strong>Trade-offs:</strong></p>
<ul>
<li><strong>Where errors surface</strong>: schema-on-write fails a bad write immediately, at the writer. Schema-on-read accepts a typo'd field, and some reader (perhaps another team's analytics job months later) trips over it.</li>
<li><strong>Cost of change</strong>: schema-on-read changes are free up front, since you just start writing the new shape. But old shapes live on, so every reader carries branches like <code>if (!u.first_name) u.first_name = u.name.split(' ')[0]</code> unless you backfill. Schema-on-write needs a migration, after which readers see one shape.</li>
<li><strong>Documentation</strong>: an explicit schema describes the data in one place. An implicit one is scattered across code.</li>
</ul>
<p><strong>Migration cost, precisely:</strong> <code>ALTER TABLE ... ADD COLUMN</code> is usually metadata-only. That's true in PostgreSQL for nullable columns, and since version 11 for non-volatile defaults too. In MySQL, <code>ALGORITHM=INSTANT</code> has covered an appended column since 8.0.12. The slow part everywhere is the <code>UPDATE</code> backfill that rewrites every row. MySQL historically rebuilt the whole table for many ALTERs, which is why online schema-change tools such as Percona's pt-online-schema-change and GitHub's gh-ost exist. Leaving the new column NULL and filling it in at read time is schema-on-read inside SQL.</p>
<p><strong>Schema-on-read genuinely wins</strong> for heterogeneous records, meaning many object types where a table per type is impractical. It also wins for structure dictated by external systems you don't control, like webhook payloads or third-party events. <strong>Schema-on-write wins</strong> when records should share a structure, many independent programs read them, and correctness matters.</p>
<p><strong>Nuances:</strong> "schemaless" means implicit, not absent. MongoDB has optional <code>$jsonSchema</code> validators (3.6+), and SQL databases have JSON columns. And both approaches guarantee structure, not meaning: renaming or repurposing a field still breaks old readers.</p>`,
      followups: [
        "How would you split users.name into two columns on a 2-billion-row table with zero downtime? (See the zero-downtime migration question.)",
        "Where would you enforce required fields in a MongoDB collection?",
        "How does this relate to Avro's writer's and reader's schemas (<a href=\"#/ch4/learn/avro\">Chapter 4</a>)?",
      ],
      pitfalls: [
        "\"Schemaless means no schema\"",
        "Claiming every ALTER TABLE locks and copies the table",
        "Assuming schema-on-write removes the need to coordinate readers during a change",
      ],
      section: "schema-flexibility",
    },
    {
      id: "q-zero-downtime-migration",
      q: "You must split users.name into first_name and last_name on a 2-billion-row table with zero downtime. Walk me through it.",
      diff: "hard",
      a: `<p>Use <strong>expand/contract</strong> (parallel change): never change a column in place. Add the new shape, move everything over, then remove the old one. Each step deploys on its own and can be rolled back.</p>
<ol>
<li><strong>Agree on the split rule first.</strong> Names don't split cleanly (single names, multi-part surnames, family-name-first conventions). Decide with product what happens to ambiguous cases. You may want to keep a full display name anyway.</li>
<li><strong>Expand.</strong> Add nullable <code>first_name</code> and <code>last_name</code>. That's metadata-only in PostgreSQL and <code>ALGORITHM=INSTANT</code> in MySQL 8.0.12+. On older MySQL, use an online schema-change tool (gh-ost, pt-online-schema-change). Set a short <code>lock_timeout</code> so the ALTER can't wait behind a long transaction while blocking everything queued behind it.</li>
<li><strong>Dual-write.</strong> Deploy code that writes <code>name</code> and the new columns on every insert and update. During a rolling deploy, old versions still write only <code>name</code>. So start the backfill after the deploy completes, or make it repeatable.</li>
<li><strong>Backfill in batches.</strong> Update by primary-key range, a few thousand rows at a time, <code>WHERE first_name IS NULL</code>, throttled on replication lag and lock waits, and resumable. Never one giant UPDATE. On 2 billion rows it would hold locks for hours, bloat the table (PostgreSQL MVCC keeps old row versions), and leave every replica far behind.</li>
<li><strong>Read with fallback.</strong> Reads prefer the new columns and fall back to splitting <code>name</code> while the backfill runs: schema-on-read inside SQL.</li>
<li><strong>Verify, then switch.</strong> Count remaining NULLs, compare samples, then move all reads to the new columns.</li>
<li><strong>Enforce.</strong> In PostgreSQL add <code>CHECK (first_name IS NOT NULL) NOT VALID</code> (instant), then <code>VALIDATE CONSTRAINT</code>, which scans without blocking writes. From PostgreSQL 12, <code>SET NOT NULL</code> can then skip its own full scan.</li>
<li><strong>Contract.</strong> Stop writing <code>name</code>, and drop it once no reader (other services, analytics jobs) uses it.</li>
</ol>
<p><strong>Rollback</strong> is easy at every step before the contract phase, because the old column stays complete and authoritative. In a document database the same dance happens without the ALTER. New writes use the new shape, readers handle both, and an optional background job rewrites old documents.</p>`,
      followups: [
        "How do you keep replicas from falling behind during the backfill?",
        "What would the same change look like in a document database?",
        "How do you roll back halfway through?",
      ],
      pitfalls: [
        "A single UPDATE over the whole table in one transaction",
        "Forgetting that old app versions keep writing the old column during a rolling deploy",
        "Assuming every name has exactly two parts",
      ],
      section: "schema-flexibility",
    },
    {
      id: "q-variable-attributes",
      q: "An e-commerce catalog sells TVs (screen size, refresh rate), shirts (size, color, fabric) and books (ISBN, author), and new categories appear every month. How would you store product attributes?",
      diff: "medium",
      a: `<p>This is the "heterogeneous items" case where schema-on-read genuinely helps. Lay out the options and their costs:</p>
<ol>
<li><strong>One wide table</strong> with a nullable column per attribute: simple, but sparse, and every new attribute is a migration.</li>
<li><strong>A table per category</strong>: typed and constrained, but every new category is a schema change, and cross-category queries need UNIONs.</li>
<li><strong>Entity-attribute-value rows</strong> <code>(product_id, attribute, value)</code>: endlessly flexible, but types and constraints are lost, and reading one product needs a pivot or one self-join per attribute. Usually an anti-pattern at scale.</li>
<li><strong>The pragmatic answer: a relational core plus a JSON column.</strong> Real columns with constraints cover what every product has and what you filter, join or aggregate on: <code>id, category, brand, price, stock</code>. A <code>jsonb attrs</code> column holds the category-specific attributes. Index what you query: a GIN index for containment, e.g. <code>attrs @&gt; '{"color": "red"}'</code>. Use an expression index for ranges, e.g. <code>CREATE INDEX ON products (((attrs-&gt;&gt;'screen_in')::numeric))</code>. Validate with CHECK constraints or JSON Schema in the application, per category.</li>
<li><strong>A document database</strong>: the same idea with schema-on-read built in. Keep price and stock as top-level, indexed fields.</li>
</ol>
<p><strong>Faceted search</strong> across categories ("TVs, 55 inches or more, under $800, by brand, with counts") usually goes to a search index (Elasticsearch/OpenSearch). Change data capture feeds that index from the catalog.</p>`,
      followups: [
        "How would you index 'all TVs with a screen of at least 55 inches' in your design?",
        "Where do you enforce that every TV has a screen size?",
      ],
      pitfalls: [
        "Reaching for EAV by default",
        "Putting price and stock inside the JSON blob, where constraints, indexes and aggregates are awkward",
      ],
      section: "schema-flexibility",
    },

    // ── locality-and-convergence ─────────────────────────────────────────────
    {
      id: "q01",
      q: "When would you pick a document database over a relational one?",
      diff: "medium",
      a: `<p><strong>Choose by relationship shape and access pattern, not by scale folklore.</strong></p>
<p><strong>A document model fits when:</strong></p>
<ul>
<li>The data is a tree of one-to-many relationships that you load and save as a unit, like a profile with its positions or a CMS page with its blocks. That means one read, no shredding, and a natural match for application objects.</li>
<li>Records are heterogeneous, or their structure is set by systems you don't control (event payloads, webhooks), so schema-on-read helps.</li>
<li>There are few references between records, or they are cheap to resolve (a small reference list cached in memory).</li>
<li>Documents stay small and bounded. You don't keep appending to them.</li>
</ul>
<p><strong>Stay relational when:</strong></p>
<ul>
<li>Shared entities are referenced from many places; that's <strong>many-to-one</strong> (regions, companies, products). Or many-to-many relationships matter (users ↔ groups). Either way, joins keep each fact in one place.</li>
<li>Constraints and multi-record transactions are the norm, or queries slice across records (reporting, "who worked at Acme?").</li>
</ul>
<p><strong>Often the best answer is a hybrid.</strong> A relational schema with a JSON/JSONB column for the genuinely variable part (product attributes, preferences) works, or a document store with references plus <code>$lookup</code> where needed.</p>
<p><strong>Not good reasons:</strong> "it scales" and "no schema". Scale is a property of implementations, and Spanner, CockroachDB and Vitess-sharded MySQL scale relational data. The schema doesn't go away; it just moves into every reader. And "documents can't do transactions" is outdated: MongoDB has had multi-document transactions since 4.0 (2018), though they cost more than single-document writes, which are atomic by themselves.</p>`,
      followups: [
        "Your app later needs many-to-many (users ↔ groups). What now?",
        "How big can a document get, and what happens as it grows?",
        "Would you put product attributes in a JSON column or in a document database?",
      ],
      pitfalls: [
        "\"NoSQL = no schema\"",
        "\"NoSQL = scale\"",
        "Saying document databases can't join or run transactions (outdated since $lookup in 3.2 and transactions in 4.0)",
      ],
      section: "locality-and-convergence",
    },

    // ── declarative-queries ─────────────────────────────────────────────
    {
      id: "q05",
      q: "Explain declarative vs imperative query languages. Why is SQL declarative?",
      diff: "easy",
      a: `<p><strong>Imperative</strong> code spells out the steps and their order: loop over the animals, test each one, append the sharks to a result list. <strong>Declarative</strong> code states the conditions the result must satisfy and how to transform it (filter, sort, group, aggregate). The algorithm is left to the system: <code>SELECT * FROM animals WHERE family = 'Sharks'</code>.</p>
<p>SQL is declarative because it follows Codd's relational algebra. You describe a set of rows, and the <strong>query optimizer</strong> chooses how to run the query. It picks the access path (which index, or a scan), the join order and algorithm (nested loop, hash, merge), and the degree of parallelism. It makes those choices using statistics about the data.</p>
<p><strong>Why it matters:</strong></p>
<ul>
<li><strong>Free improvements</strong>: add an index or upgrade the engine, and existing queries can get faster with no code change. PostgreSQL 9.6 started running existing queries in parallel across cores.</li>
<li><strong>Storage freedom</strong>: the database can move rows around (vacuuming, compaction, reclustering) because SQL promises no order without <code>ORDER BY</code>. Imperative code that iterates storage often depends on order without realizing it.</li>
<li><strong>Parallelism</strong>: CPUs now grow by adding cores, not clock speed. A loop fixes an order of operations. A declarative query specifies only the pattern, so the engine can split it across cores or machines.</li>
<li><strong>Concision</strong>: less code, fewer places for bugs.</li>
</ul>
<p><strong>A browser analogy:</strong> the CSS rule <code>li.selected &gt; p { background: blue; }</code> stays correct as the <code>selected</code> class moves, and it gets faster as browsers improve. JavaScript that walks the DOM and sets styles must remember to undo them. It must also be rewritten to use newer APIs such as <code>querySelectorAll</code>.</p>`,
      followups: [
        "What can go wrong with letting the optimizer choose? (See the declarative trade-offs question.)",
        "Where does MapReduce sit on this spectrum?",
        "Why doesn't SQL return rows in insertion order?",
      ],
      pitfalls: [
        "Equating declarative with \"shorter code\" and missing the optimizer and parallelism arguments",
        "Relying on the order rows come back without ORDER BY",
      ],
      section: "declarative-queries",
    },
    {
      id: "q-declarative-tradeoffs",
      q: "Declarative queries let the optimizer choose the plan. When does that hurt, and what do you do about it?",
      diff: "medium",
      a: `<p><strong>The benefit, briefly:</strong> the plan adapts to indexes, data size, cores and storage changes without touching the query.</p>
<p><strong>When it hurts:</strong></p>
<ul>
<li><strong>Misestimates</strong>: stale statistics after a bulk load, skew or correlated columns make a predicate look selective when it isn't, or vice versa. Skew means, for example, that one customer owns 40% of orders. Correlated columns are things like city and postal code. The optimizer then picks, say, a nested loop over millions of rows.</li>
<li><strong>Parameter-sensitive plans</strong>: a cached plan built for a rare value gets reused for a common one (SQL Server's "parameter sniffing").</li>
<li><strong>Plan regressions</strong>: a version upgrade or statistics refresh flips a plan overnight, with no code change to blame.</li>
<li><strong>Generated SQL</strong>: an ORM emits pathological queries (N+1 patterns, giant IN lists, needless joins).</li>
<li><strong>Surprises that are actually correct</strong>: the optimizer ignores your new index because the predicate matches a quarter of the table. There, a sequential or bitmap scan really is cheaper.</li>
</ul>
<p><strong>What to do</strong>, roughly in order:</p>
<ol>
<li><strong>Read the plan</strong>: <code>EXPLAIN (ANALYZE, BUFFERS)</code> in PostgreSQL. Compare estimated and actual row counts at each node. A large gap marks the misestimate.</li>
<li><strong>Fix the inputs</strong>: refresh statistics (<code>ANALYZE</code>), raise the statistics target, add extended statistics for correlated columns (<code>CREATE STATISTICS</code>, PostgreSQL 10+).</li>
<li><strong>Fix the access path</strong>: the right composite, partial or covering index.</li>
<li><strong>Rewrite the query</strong>: e.g. don't wrap an indexed column in a function, or split an OR across two indexes into a UNION.</li>
<li><strong>Escape hatches</strong>: optimizer hints (Oracle and MySQL, plus the pg_hint_plan extension for PostgreSQL) and plan pinning (Oracle SQL Plan Management, SQL Server Query Store).</li>
</ol>
<p>Even these fixes live in one place, the database, not in every application. That was the original argument for declarative languages.</p>`,
      followups: [
        "What do you look at first in an EXPLAIN plan?",
        "Why doesn't SQL guarantee row order without ORDER BY?",
        "How would you catch a plan regression before it reaches production?",
      ],
      pitfalls: [
        "Saying declarative is always faster than hand-written code",
        "Relying on insertion order instead of ORDER BY",
      ],
      section: "declarative-queries",
    },

    // ── mapreduce-querying ─────────────────────────────────────────────
    {
      id: "q07",
      q: "Compare MapReduce querying to SQL for analytics.",
      diff: "medium",
      a: `<p><strong>MapReduce</strong> is a low-level programming model. A map function, called once per record, emits key-value pairs. A reduce function, called once per key with all its values, combines them. In MongoDB's version, a declarative filter runs first, map reads <code>this</code> and calls <code>emit()</code>, and reduce combines values. It sits <strong>between imperative and declarative</strong>: you write code, but the framework decides where and in what order it runs.</p>
<p><strong>Strengths:</strong> arbitrary code inside (parse strings, call libraries), natural parallelism across machines, and fault tolerance. The fault tolerance exists because map and reduce must be <strong>pure</strong>: they use only their input, run no queries and have no side effects. So the system can run them anywhere, in any order, and re-run failed attempts.</p>
<p><strong>Weaknesses:</strong> two coordinated functions are harder to write than one GROUP BY. There are subtle rules: reduce may be re-applied to its own output, so it must be associative and commutative, and averaging averages is wrong. And the code is opaque, so the engine can't reorder it, push filters into it or pick indexes for it.</p>
<p><strong>SQL</strong> states the result (<code>SELECT date_trunc('month', observed_at), sum(num_animals) ... GROUP BY 1</code>) and leaves the how to the optimizer. Nothing about SQL restricts it to one machine. Some SQL engines did compile to MapReduce: Hive originally turned HiveQL into Hadoop MapReduce jobs. Most modern ones don't. Spark SQL compiles to Spark's own DAG of stages, and Trino, BigQuery and Flink SQL have their own distributed execution engines.</p>
<p><strong>History settled the interface question:</strong> MongoDB added the declarative aggregation pipeline in 2.2 (2012) and deprecated map-reduce in 5.0 (2021). MapReduce is a reasonable <em>runtime</em> idea, but SQL-like languages won as the <em>interface</em>. MapReduce as a distributed batch engine is the subject of <a href="#/ch10/learn/mapreduce-and-hdfs">Chapter 10</a>.</p>`,
      followups: [
        "Why must map and reduce be pure? (See the purity question.)",
        "How would you compute a monthly average with map and reduce?",
        "Does Spark SQL run MapReduce jobs under the hood?",
      ],
      pitfalls: [
        "Saying Spark SQL compiles to MapReduce",
        "Recommending mapReduce for new in-database analytics in MongoDB",
        "Forgetting the purity requirement",
      ],
      section: "mapreduce-querying",
    },
    {
      id: "q-mapreduce-purity",
      q: "Why must map and reduce functions be pure, and what goes wrong if a reduce function isn't associative?",
      diff: "medium",
      a: `<p><strong>Pure</strong> means the output depends only on the input, and the function does nothing else. No database queries, no writes to external systems, no clock or randomness that changes the result.</p>
<p><strong>Why it's required:</strong> the framework wants the freedom to run map and reduce on any node, in any order, any number of times. If a node dies mid-task, the task is re-run elsewhere and the partial output discarded. A slow task may even be run twice speculatively (<a href="#/ch10/learn/reduce-side-joins">Chapter 10</a>). That's only safe if running a function twice is indistinguishable from running it once. A mapper that increments an external counter or sends an email repeats that effect on every retry, and the effect can't be discarded. (MongoDB doesn't even give map and reduce access to the database.)</p>
<p><strong>Why reduce must be associative and commutative:</strong> reduce may run on partial groups and then again on its own outputs. Hadoop calls this a combiner, and MongoDB calls it re-reduce. So <code>reduce(k, [reduce(k, [a, b]), c])</code> must equal <code>reduce(k, [a, b, c])</code> for any grouping and order. The output must also have the same type as the emitted values. Sum, count, min and max qualify; average doesn't.</p>
<p><strong>The classic bug, averaging averages:</strong> four December sightings of 3, 4, 1 and 2 sharks. If reduce averages, [3, 4] reduces to 3.5 and re-reducing [3.5, 1, 2] gives about 2.17, but the true mean is 2.5. Fix: emit <code>{sum, count}</code> pairs, reduce by adding both fields, and divide once at the end (MongoDB's <code>finalize</code> function, or a final projection).</p>`,
      followups: [
        "How would you compute an average correctly with MapReduce?",
        "What replaced mapReduce in MongoDB and why?",
      ],
      pitfalls: [
        "Computing an average of averages",
        "Writing to an external database from inside map",
      ],
      section: "mapreduce-querying",
    },

    // ── property-graphs ─────────────────────────────────────────────
    {
      id: "q06",
      q: "What problem does the graph data model solve that relational struggles with?",
      diff: "medium",
      a: `<p><strong>Variable-depth traversal over highly connected data</strong>, where many-to-many relationships dominate and the questions are about paths.</p>
<p>Example: "people born in the US who now live in Europe". Birthplaces are recorded at different granularities: a city, a state, or the country itself. So the path from a person up to "United States" is 0, 1, 2 or more <code>WITHIN</code> hops. In Cypher:</p>
<pre><code>MATCH (p:Person)-[:BORN_IN]-&gt;()-[:WITHIN*0..]-&gt;(:Location {name: 'United States'}),
      (p)-[:LIVES_IN]-&gt;()-[:WITHIN*0..]-&gt;(:Location {name: 'Europe'})
RETURN p.name</code></pre>
<p><strong>What SQL struggles with, precisely:</strong> SQL <em>can</em> traverse arbitrary depth with <code>WITH RECURSIVE</code>, but the query is verbose. The book's version is 29 lines against 4 of Cypher. Each hop is a join. And the common shortcut, a fixed number of self-joins, silently misses anyone one level deeper than planned, and it breaks again whenever a level is added.</p>
<p>Graphs also make heterogeneous relationships cheap. One graph holds <code>KNOWS</code>, <code>WORKS_AT</code>, <code>BORN_IN</code> and <code>LIVES_IN</code> edges between different kinds of vertices. Any vertex can link to any other without a schema change, and edges can be followed in both directions. People within three hops of Alice:</p>
<pre><code>MATCH (alice:Person {name: 'Alice'})-[:KNOWS*1..3]-&gt;(p)
WHERE p &lt;&gt; alice
RETURN DISTINCT p</code></pre>
<p>Binding the start node keeps the query from scanning everyone. <code>WHERE p &lt;&gt; alice</code> matters because a cycle (alice → bob → alice) would otherwise return Alice herself. And <code>DISTINCT</code> removes people reachable by several paths.</p>
<p><strong>Real uses:</strong> social graphs (Facebook's TAO), fraud rings sharing devices or cards, network and dependency topology, knowledge graphs, the ICIJ's Panama Papers investigation (Neo4j).</p>
<p><strong>Modern:</strong> SQL:2023 added SQL/PGQ (graph patterns over relational tables), and ISO published GQL in 2024.</p>
<p><strong>Not a free lunch:</strong> unbounded traversals on dense graphs explode, and graphs are hard to partition. Whole-dataset aggregates are better done in SQL or a batch engine.</p>`,
      followups: [
        "How do you stop a variable-length traversal from exploding on a dense graph?",
        "How would you store a property graph in PostgreSQL?",
        "How might the optimizer decide where to start the emigrants query?",
      ],
      pitfalls: [
        "\"Graph databases are always faster for joins\"",
        "Claiming SQL can't do recursion",
        "Running unbounded *.. patterns from an unbound start node in production",
      ],
      section: "property-graphs",
    },
    {
      id: "q-hierarchy-in-sql",
      q: "You need to store an org chart (or a product category tree) and query 'everything under node X at any depth'. Would you use SQL or a graph database?",
      diff: "medium",
      a: `<p><strong>SQL handles this well</strong>. A tree doesn't need a graph database.</p>
<p><strong>Default design:</strong> an adjacency list, <code>categories(id, parent_id, name)</code> with an index on <code>parent_id</code>, queried with a recursive CTE:</p>
<pre><code>WITH RECURSIVE subtree AS (
  SELECT id, name FROM categories WHERE id = 42
  UNION
  SELECT c.id, c.name
  FROM categories c JOIN subtree s ON c.parent_id = s.id
)
SELECT * FROM subtree;</code></pre>
<ul>
<li><strong>Portability:</strong> <code>WITH RECURSIVE</code> in PostgreSQL, MySQL 8.0+ and SQLite. SQL Server, Oracle and DB2 write recursive CTEs without the RECURSIVE keyword, and Oracle also has <code>CONNECT BY</code>.</li>
<li><strong>Cycles:</strong> <code>UNION</code> (not <code>UNION ALL</code>) discards rows already produced, so a cycle created by a bad update ends the recursion instead of looping forever. If you add a depth or path column, rows in a cycle are no longer duplicates. So add an explicit guard: track the visited path, use PostgreSQL 14's <code>CYCLE</code> clause, or cap the depth. Better still, prevent cycles on write.</li>
</ul>
<p><strong>Alternatives trade write cost for read speed.</strong> A materialized path (<code>'/1/4/9'</code>, e.g. PostgreSQL's ltree) makes subtree reads a prefix match, but moving a subtree rewrites every descendant. Nested sets make reads a range query, but inserts renumber many rows. A closure table stores every ancestor-descendant pair, so any-depth reads are one indexed lookup, at the cost of extra rows per insert.</p>
<p><strong>A graph database earns its place</strong> when traversals are arbitrary-depth <em>and</em> multi-relational <em>and</em> ad hoc: several edge types, patterns like "colleagues of colleagues who worked at X". The other trigger is when the graph is the core of the product. In between, SQL:2023's SQL/PGQ brings graph pattern queries to relational tables.</p>`,
      followups: [
        "How do you prevent cycles?",
        "Which representation is best if the tree changes constantly vs rarely?",
        "Your recursive query never finishes. What happened?",
      ],
      pitfalls: [
        "Claiming SQL can't do recursion",
        "Hard-coding a fixed number of self-joins",
      ],
      section: "property-graphs",
    },

    // ── triples-and-datalog ─────────────────────────────────────────────
    {
      id: "q-property-graph-vs-rdf",
      q: "Property graph vs RDF triple store: what's the difference, and when would you pick each?",
      diff: "medium",
      a: `<p><strong>Property graph:</strong> vertices and edges each have an ID and key-value properties, and each edge has a label, its type. You query it with declarative Cypher/GQL or imperative Gremlin. It's geared to application-centric traversal: "friends of friends who work at X".</p>
<p><strong>RDF triple store:</strong> everything is a <code>(subject, predicate, object)</code> triple. Properties and relationships are the same mechanism: <code>lucy :age 33</code> and <code>lucy :marriedTo alain</code> are both just predicates. Names are URIs, so datasets from different publishers merge without clashes. Queries use SPARQL, with property paths such as <code>:within*</code>. And there are standards for vocabularies and inference (RDFS, OWL).</p>
<p><strong>The practical difference shows up on relationship properties.</strong> To record that Lucy lived in London from 2010 to 2015, a property graph puts <code>{from: 2010, to: 2015}</code> on the <code>LIVED_IN</code> edge. In RDF you have three options: introduce an intermediate node (a "residence" with person, place, from and to), use reification, or use RDF-star. RDF-star lets a triple be the subject of another triple, and the W3C is standardizing it as part of RDF 1.2.</p>
<p><strong>Pick RDF</strong> for data integration, linked or open data, and knowledge graphs that span sources. Wikidata publishes its graph as RDF behind a public SPARQL endpoint, and schema.org markup (often JSON-LD) is how search engines read structured facts from web pages. <strong>Pick a property graph</strong> for traversal-heavy application data you own: fraud detection, recommendations, network topology. Some services support both. Amazon Neptune supports Gremlin, openCypher and SPARQL.</p>`,
      followups: [
        "How would you record that Lucy lived in London from 2010 to 2015 in each model?",
        "What does SPARQL's :within* do?",
        "Why do URIs matter when merging datasets from two organizations?",
      ],
      pitfalls: [
        "Saying RDF died with the semantic web",
        "Claiming triple stores can't express edge properties at all",
      ],
      section: "triples-and-datalog",
    },
  ],
});
