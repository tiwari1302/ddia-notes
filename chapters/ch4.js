// Chapter 4: Encoding and Evolution
// Authoring guide: docs/AUTHORING.md
DDIA.registerChapter({
  id: "ch4",
  part: 1,
  number: 4,
  title: "Encoding and Evolution",
  tagline: "Data outlives the code that wrote it: encode it so old and new versions can keep reading each other's bytes.",
  overview: `<p>Whenever data leaves a process, it has to be turned into bytes. That happens when you write it to a file or a database, send it over the network, put it on a queue or cache it. The code that later reads those bytes may be <strong>older or newer</strong> than the code that wrote them.</p><p>This chapter compares the ways of doing the conversion: built-in language serialization, textual formats (JSON, XML, CSV) and schema-driven binary formats (Thrift, Protocol Buffers, Avro). It judges them on size, speed, cross-language support and safety. Above all it judges <strong>evolvability</strong>, meaning how well a format lets the data's shape change over time.</p>
<p>The central tension is simple. You want to change code continuously, but you can never change everything at once. Servers are upgraded a few at a time, mobile apps update months later or never, and stored records keep the shape they were written in for years. So old and new versions always coexist, and you need two kinds of compatibility. <strong>Backward compatibility</strong> means new code can read old data. <strong>Forward compatibility</strong> means old code can read new data, without destroying the parts it doesn't understand.</p><p>A second trade-off runs through the formats. The more the bytes leave out, the smaller they get, but the more the reader depends on having exactly the right schema. First the bytes drop field names, then even tags.</p>
<p>The ideas build on each other. <a href="#/ch4/learn/why-encoding">Rolling upgrades and rollbacks</a> make compatibility in both directions a requirement. <a href="#/ch4/learn/language-specific-formats">Language-specific formats</a> fail that requirement, and they are insecure too. <a href="#/ch4/learn/textual-formats">JSON and friends</a> fix portability, but they are vague about numbers and bulky. A schema lets the bytes drop field names. <a href="#/ch4/learn/thrift-protobuf">Thrift and Protobuf</a> use numeric tags instead, which brings its own <a href="#/ch4/learn/field-tags-evolution">rules for evolution</a>. <a href="#/ch4/learn/avro">Avro</a> drops the tags too and matches the writer's schema (the one the data was written with) to the reader's by field name. <a href="#/ch4/learn/merits-of-schemas">Schema registries</a> turn compatibility into an automated check.</p><p>The chapter then applies all of this to the three ways data flows: <a href="#/ch4/learn/dataflow-databases">through databases</a>, <a href="#/ch4/learn/dataflow-services">through services</a>, and <a href="#/ch4/learn/dataflow-messages">through message brokers and actors</a>. With databases, data outlives code, so you preserve unknown fields and use expand/contract. With services, servers upgrade first, clients you can't upgrade need API versioning, and a remote call isn't a local one.</p>`,

  // ------------------------------------------------------------------
  // CONCEPTS (teaching order, grouped by deep-dive section)
  // ------------------------------------------------------------------
  concepts: [
    // --- why-encoding ---
    {
      id: "encoding-serialization",
      term: "Encoding / serialization",
      def: `Encoding means translating data between two forms. One is the <strong>in-memory</strong> form: objects, structs, lists, hash maps and trees linked by pointers, all shaped for fast CPU access. The other is a <strong>self-contained sequence of bytes</strong> that another process, another machine or a future run of the same program can understand. Encoding is also called serialization or marshalling. The reverse is decoding, parsing, deserialization or unmarshalling. This "serialization" has nothing to do with <a href="#/ch7/learn/serial-execution">serializable isolation</a> in transactions (ch7), which is why the book prefers "encoding".`,
      problem: `In-memory objects are webs of pointers that mean nothing outside the process that created them. Storing data or sending it anywhere needs a form that stands on its own.`,
      why: `Every process boundary is an encoding boundary. That includes writing a file or a database row, sending a request, publishing to a queue and putting a value in a cache. The format you pick there decides six things at once. It decides whether old and new code can read each other's bytes in both directions, which languages can read them, and how big the bytes are. It also decides how fast they encode and decode, whether a human can read them, and whether decoding untrusted input is safe.<br><br>Once data is stored, or other teams depend on it, the format is very hard to change. So it's an architecture decision, not a library detail.`,
      ex: `A Python service calls <code>json.dumps</code> on a dict and stores it in Redis. A Go service calls <code>proto.Marshal</code> on a struct and sends it as a gRPC request. A Java producer encodes an Avro record and publishes it to Kafka. All three sets of bytes will later be read by code running a different version.`,
      section: "why-encoding",
    },
    {
      id: "rolling-upgrade",
      term: "Rolling upgrade",
      def: `Deploying a new version to a few nodes at a time, checking their health, and then continuing, so the service never goes down. It's also called a staged rollout. A canary release is a variant that starts with a small slice of traffic. For a while, old and new versions run side by side and read each other's data.`,
      problem: `Stopping every server to upgrade at once means downtime and big-bang risk. Rolling upgrades remove both, but they make mixed versions the normal state, which is why encodings need backward and forward compatibility.`,
      why: `Rolling upgrades mean no downtime, and they make frequent small releases cheap. A bad release is caught on a few nodes and rolled back early. The price is that <strong>mixed versions are the normal state</strong>. For servers that lasts minutes or hours, for client apps months or years because some users never update, and for stored data as long as you keep it. Every pair of versions that can coexist must be able to read each other's data in both directions. A rollback brings back old code but never old data, so old code then meets whatever the new code already wrote.`,
      ex: `A Kubernetes Deployment's default strategy is <code>RollingUpdate</code> with <code>maxSurge: 25%</code> and <code>maxUnavailable: 25%</code>. So old and new pods serve traffic together during every routine deploy. Mixed versions can be catastrophic. At Knight Capital in August 2012, new trading code reached 7 of 8 servers. The eighth server gave a repurposed flag its old meaning and reactivated retired "Power Peg" code. The firm lost more than $440 million in about 45 minutes.`,
      section: "why-encoding",
    },
    {
      id: "backward-compatibility",
      term: "Backward compatibility",
      def: `<strong>Newer code can read data written by older code.</strong> Example: v2 adds an optional <code>photo_url</code> field; when v2 reads a record written by v1, it finds no value and fills in the default.`,
      problem: `New code must handle the data that is already stored and the requests from clients that haven't upgraded yet.`,
      why: `This is usually the easier direction. Whoever writes the new code knows the old format and can handle it explicitly, with defaults or fallback reads. It lets you ship a new reader without first rewriting every stored record. Backward compatibility typically breaks in three ways. You add a required field, which old records can't contain. You add an Avro field without a default. Or you change a field's type in a way the reader can't convert. Mnemonic: new code looks <em>back</em> at old data.`,
      ex: `PostgreSQL 11+ records a non-volatile <code>ADD COLUMN ... DEFAULT</code> in the catalog and returns that default for old rows without rewriting the table. Confluent Schema Registry's default mode, BACKWARD, checks exactly this direction: can the new schema read data written with the previous one?`,
      section: "why-encoding",
    },
    {
      id: "forward-compatibility",
      term: "Forward compatibility",
      def: `<strong>Older code can read data written by newer code</strong>, typically by ignoring fields and values it doesn't know. Ideally it also preserves them, so they survive if the old code writes the record back.`,
      problem: `During rolling upgrades and after rollbacks, old code meets data from newer code that it couldn't have anticipated.`,
      why: `You need it whenever some nodes already run the new version and write new-format data. Nodes that haven't upgraded yet, or were rolled back, must still read it. It is the harder direction.<br><br>The old code was written before the change existed, so it can only cope generically. It can skip unknown tags using their wire type (the type code stored with each value), ignore unknown JSON properties, or treat unknown enum values as "unknown". Ignoring is not enough if old code decodes a record into its own model and saves it whole. Then it must carry the unknown fields along, or it deletes them. Mnemonic: old code copes with data from the <em>future</em>.`,
      ex: `A Protobuf v1 reader that meets tag 4 reads its wire type (LEN) and skips that many bytes. It keeps them as an unknown field and re-emits them when it serializes the message. A Java client using Jackson's defaults is <em>not</em> forward compatible. <code>FAIL_ON_UNKNOWN_PROPERTIES</code> is on, so one new response field makes it throw <code>UnrecognizedPropertyException</code>.`,
      section: "why-encoding",
    },

    // --- language-specific-formats ---
    {
      id: "language-specific-encoding",
      term: "Language-specific encoding",
      def: `Serialization built into a language or its ecosystem. Examples are Java's <code>java.io.Serializable</code>, Python's <code>pickle</code>, Ruby's <code>Marshal</code> and third-party libraries such as Kryo for Java. One call turns an arbitrary object graph (objects that point to each other, cycles included) into bytes. To rebuild it, <strong>the decoder instantiates whatever classes the byte stream names</strong>.`,
      problem: `Developers wanted zero-effort persistence of arbitrary objects. The convenience came with language lock-in, remote-code-execution risk, brittle versioning and bloat.`,
      why: `Four problems, in rising order of danger. <strong>Lock-in</strong>: the bytes encode one language's classes, often one library version's, so other languages and other organizations can't read them. <strong>Versioning</strong> is an afterthought. A changed <code>serialVersionUID</code> raises <code>InvalidClassException</code>, and renaming or moving a class can make old data unreadable. <strong>Efficiency</strong>: Java's built-in format embeds class descriptors and is notoriously bulky and slow.<br><br><strong>Security</strong>: decoding instantiates the classes named in the input, so attacker-controlled bytes can pick classes whose deserialization hooks chain together into remote code execution. Such hooks include Java's <code>readObject</code>, <code>hashCode</code> while a HashMap is being rebuilt, and Python's <code>__reduce__</code>. These "gadget chains" are built from ordinary libraries on the classpath, so no bug in your own code is needed. A type check after decoding comes too late. Use these formats only for transient, trusted, same-language data.`,
      ex: `Frohoff and Lawrence's "Marshalling Pickles" talk (2015) and their ysoserial tool demonstrated Java gadget chains. In November 2015 FoxGlove Security published working exploits for WebLogic, WebSphere, JBoss, Jenkins and OpenNMS via Apache Commons Collections. Python's documentation warns that pickle is not secure. Java never removed serialization. It added deserialization filters instead (JEP 290 in JDK 9, backported to 8u121). The same risk reached machine learning. Hugging Face created the data-only safetensors format, and PyTorch 2.6 made <code>torch.load</code> default to <code>weights_only=True</code>.`,
      section: "language-specific-formats",
    },

    // --- textual-formats ---
    {
      id: "json-xml-csv",
      term: "JSON, XML, CSV",
      def: `Textual formats that every language can parse and humans can read, but with weak typing. <strong>XML and CSV can't tell the number 1337 from the string "1337"</strong> without an external schema. JSON separates strings from numbers. But it has no integer/float distinction and leaves precision to the parser, so integers above 2^53 lose precision in JavaScript. None of the three can carry raw bytes, so binary data is Base64-encoded, which adds 33%. Schemas (XML Schema, JSON Schema) are optional and complex. CSV has no schema at all, and its escaping rules (RFC 4180) are implemented inconsistently.`,
      problem: `Language-specific formats locked data into one language. Organizations needed formats that any language, and any human, could read.`,
      why: `They won because they're readable and universal. For data interchange between organizations, getting everyone to agree on any format is the hard part, and these are good enough. Their weaknesses are traps rather than blockers. The meaning of each field (units, number types, which strings are dates or Base64) ends up hard-coded in every consumer. Big IDs can silently change value. At high volume the verbosity and parsing cost add up: the book's example record takes 81 bytes as JSON versus 32–34 bytes in schema-driven binary formats.`,
      ex: `Twitter's v1.1 API returned every 64-bit ID twice, as a number <code>id</code> and a string <code>id_str</code>, because JavaScript rounds the number. Discord returns snowflake IDs only as strings. Plain text carries no types at all, so spreadsheets guess. Ziemann et al. (2016) found that roughly one in five genomics papers with Excel gene lists had gene names silently turned into dates, such as SEPT2 becoming 2-Sep. In 2020 the HUGO committee renamed the affected genes (SEPT1 → SEPTIN1, MARCH1 → MARCHF1).`,
      section: "textual-formats",
    },
    {
      id: "binary-json-variants",
      term: "Binary JSON variants",
      def: `Binary encodings of the JSON data model: MessagePack, BSON, BJSON, UBJSON, BISON and Smile. WBXML and Fast Infoset do the same for XML. Some extend JSON's types. MessagePack distinguishes integers from floats and has a binary type. BSON adds dates, int32/int64, Decimal128, ObjectId and binary data. But <strong>none has a schema, so every record still spells out every field name</strong>. The book's example shrinks only from 81 bytes to 66 as MessagePack, and you lose human readability.`,
      problem: `Teams wanted to cut JSON's size and parsing cost at scale without giving up its schemaless flexibility.`,
      why: `The limit here is the missing schema, not the type system. As long as field names travel with the data, you can only save on punctuation and number encoding. Some of these formats don't even aim to be small. BSON adds length prefixes so readers can skip over fields quickly. It can end up larger than the equivalent JSON, because an array stores its indexes "0", "1", ... as keys. The saving is modest, and that observation is what motivates schema-driven formats.`,
      ex: `MongoDB stores documents as BSON, with a 16 MB limit per document. Fluentd's forward protocol carries log events as MessagePack. PostgreSQL's <code>jsonb</code> (9.4, 2014) is a decomposed binary form of JSON. It is slower to write than the text <code>json</code> type, but faster to query, and it can be indexed.`,
      section: "textual-formats",
    },

    // --- thrift-protobuf ---
    {
      id: "thrift-protocol-buffers",
      term: "Thrift & Protocol Buffers",
      def: `Two schema-driven binary formats: <strong>Thrift</strong> (Facebook, open-sourced 2007, now an Apache project) and <strong>Protocol Buffers</strong> (Google, open-sourced 2008). You declare the schema, meaning the fields and their types, in an interface definition language, and a code generator produces classes for many languages. On the wire each field is a <strong>numeric tag</strong>, a type and a value, never a name. The book's example record takes 59 bytes in Thrift BinaryProtocol, 34 in Thrift CompactProtocol and 33 in Protobuf, against 81 in JSON. The keywords <code>required</code> and <code>optional</code> don't change the encoding at all. <code>required</code> is only a runtime check that the field was set.`,
      problem: `At Google and Facebook scale, bloated self-describing formats and hand-written, multi-version marshalling code were both too expensive. Google's protobuf documentation describes the index server's hand-written request code, full of version checks like "if (version == 3)".`,
      why: `Replacing names with tags and writing integers as varints (variable-length integers) cuts the record by more than half and makes parsing cheap. The schema also doubles as a checked contract, with generated, typed code. There are costs. The bytes are unreadable without the schema: <code>protoc --decode_raw</code> shows only tag numbers and wire types. You need a build step. Code generation is also less appealing in dynamically typed languages.<br><br>One structural difference: Thrift has a real list type, which stores the element type plus a count and can be nested. A Protobuf <code>repeated</code> field is just the same tag appearing several times. Numeric ones are packed into one length-delimited run, which is the default in proto3.`,
      ex: `Take the book's proto2 schema: <code>message Person { required string user_name = 1; optional int64 favorite_number = 2; repeated string interests = 3; }</code>. The example record encodes as <code>0a 06 "Martin" 10 b9 0a 1a 0b "daydreaming" 1a 07 "hacking"</code>, which is 33 bytes. gRPC uses Protobuf over HTTP/2. Google open-sourced gRPC in 2015 as the public successor to its internal Stubby. Meta keeps its own fork of Thrift, called fbthrift.`,
      section: "thrift-protobuf",
    },
    {
      id: "interface-definition-language",
      term: "IDL and code generation",
      def: `An interface definition language describes your data in a language-neutral schema file (<code>.proto</code>, <code>.thrift</code>, <code>.avdl</code>). Tools then generate classes, encoders, decoders and RPC stubs (code that makes a remote call look local) for many languages.`,
      problem: `Hand-written parsers in each language drift apart and fill up with ad hoc version checks. A single machine-readable contract keeps every implementation in sync and documents the data.`,
      why: `The schema becomes a contract that a compiler checks. Every language gets identical encoders. Every change shows up as a diff that tools can judge: <code>buf breaking</code> fails CI on incompatible <code>.proto</code> edits. Generated classes give type checking and autocompletion in statically typed languages. The costs are a build step and generated code to manage. There is also less benefit in dynamically typed languages, which is one reason Avro makes code generation optional.`,
      ex: `<code>protoc --java_out=gen --python_out=gen person.proto</code> generates Java and Python classes from one file. A <code>service</code> block in the same file also produces gRPC client stubs and server interfaces. <code>thrift --gen go</code> does the same for Thrift. Avro IDL (<code>.avdl</code>) compiles to JSON schemas (<code>.avsc</code>).`,
      section: "thrift-protobuf",
    },
    {
      id: "varint-zigzag",
      term: "Varint and zigzag encoding",
      def: `Variable-length integers (varints) use 7 bits per byte, and the high bit means "more bytes follow". Small numbers take one byte, and bigger ones take more. For example, 1337 becomes the two bytes <code>b9 0a</code>. <strong>Zigzag</strong> first maps signed numbers to unsigned ones, so small negative numbers stay small too: 0→0, −1→1, 1→2, −2→3. Protobuf also encodes each field's key, <code>(field_number &lt;&lt; 3) | wire_type</code>, as a varint.`,
      problem: `Fixed 4- or 8-byte integers waste space on values that are usually small, and plain varints of two's-complement negative numbers take 10 bytes.`,
      why: `Most integers in real data are small: counts, lengths, enum values, field keys. So variable length saves most of the space, and the same trick encodes string lengths and Protobuf keys. Zigzag matters because two's-complement negatives have their high bits set. Protobuf's plain <code>int64</code> spends 10 bytes on −1, while <code>sint64</code> zigzags it into 1 byte. Thrift's CompactProtocol and Avro zigzag all their integers. The cost is a decode loop and no fixed offsets. That's why Protobuf also offers <code>fixed32</code>/<code>fixed64</code> for values that are usually large, such as hashes.`,
      ex: `1337 is binary 101 0011 1001. Split it into 7-bit groups and emit the low group first, setting the continuation bit on every byte except the last. That gives <code>b9 0a</code>. Zigzag maps 1337 to 2674, which encodes as <code>f2 14</code> in Avro and Thrift Compact. Protobuf's key byte <code>0x0a</code> is field 1, wire type 2 (length-delimited).`,
      section: "thrift-protobuf",
    },

    // --- field-tags-evolution ---
    {
      id: "field-tags",
      term: "Field tags",
      def: `The number assigned to each field in a Thrift or Protobuf schema (<code>user_name = 1</code>). It is the field's <strong>identity on the wire</strong>, because names never appear in the binary encoding. Old code skips a tag it doesn't know, since the wire type tells it how many bytes to skip. New code uses the default when a tag it expects is missing.`,
      problem: `Field names are bulky, and renaming one would break stored data. Small numbers make encodings compact and give each field a stable identity.`,
      why: `Tags make evolution mechanical. Add fields with new tag numbers, as optional. Remove only optional fields, and reserve their numbers and names (<code>reserved 2; reserved "favorite_number";</code>) so nobody reuses them. A reused tag with the same wire type silently decodes old data into the new field and new data into the old one. Renaming is free on the wire. But it breaks Protobuf's JSON mapping and text format, which use names, and any code that refers to the old name. Changing a tag number amounts to deleting a field and adding another. Enum numbers follow the same never-reuse rule. Give frequent fields numbers 1–15, which fit in a one-byte key.`,
      ex: `<code>buf breaking --against '.git#branch=main'</code> fails a pull request that deletes a field without reserving it, or changes a field's number or type. Knight Capital's 2012 loss is the operational twin of tag reuse. A repurposed flag meant something different to the one server still running old code.`,
      section: "field-tags-evolution",
    },

    // --- avro ---
    {
      id: "avro",
      term: "Avro",
      def: `A binary format that Doug Cutting started in 2009 as a Hadoop subproject. You write schemas in Avro IDL, which is meant for humans, or in JSON, which is meant for machines. The encoding contains <strong>no field tags and no type markers</strong>. It is just values one after another, in the order of the writer's schema, meaning the schema the data was written with. Those values are length-prefixed strings, zigzag-varint integers, and a branch index for unions. That makes Avro the most compact of the book's formats, at 32 bytes for the example record. It also means a reader needs the <strong>exact writer's schema</strong> to decode anything.`,
      problem: `Tag numbers must be assigned and guarded by hand. That is painful for machine-generated schemas, such as database dumps into Hadoop, where every column of every table would need a stable tag.`,
      why: `Avro works well with dynamically generated schemas. Generate one from a table's columns, and regenerate it when the columns change. Name-based resolution keeps old and new readers working without anyone assigning or guarding tags. Code generation is optional, so dynamically typed languages and generic tools such as Spark, Hive and Pig can use it directly. The writer's schema travels once per file (in the object container file), as a version number per record, or as a registry ID per message.<br><br>The price is schema-management infrastructure. A single Avro record can't be inspected, or even safely decoded, without its writer's schema. Decoding with the wrong one can produce garbage rather than an error.`,
      ex: `Avro container files became a standard record format in HDFS. LinkedIn's Espresso prefixes each stored record with its schema version. Debezium's Avro converter derives a schema per table and registers a new version when a column is added or dropped. Apache Iceberg stores its manifest lists and manifests as Avro files.`,
      section: "avro",
    },
    {
      id: "writers-schema-vs-readers-schema",
      term: "Writer's schema vs reader's schema (Avro)",
      def: `Avro decodes bytes with the <strong>writer's schema</strong> (exactly the one used to encode them), then translates the result into the <strong>reader's schema</strong> (the shape the application expects). Fields are matched <strong>by name</strong>, so their order doesn't matter. A field only the writer has is ignored. A field only the reader has gets the reader's default. If it has no default, decoding fails.`,
      problem: `Bytes without field identifiers can only be parsed with the exact schema that wrote them, yet readers must be able to evolve independently of writers.`,
      why: `Compatibility becomes a property of a pair of schemas that a machine can check. You may add or remove only fields that have defaults. Adding one without a default breaks backward compatibility, and removing one without a default breaks forward compatibility. Aliases live in the reader's schema, so they help only the reader that declares them. A rename with an alias is backward compatible, not forward. Adding a union branch is also backward-only, since an old reader fails on a value written with the new branch.<br><br>Nullability is a union with null. Up to Avro 1.11 the specification required a union field's default to match the union's first branch, and 1.12 relaxes this to the first branch that matches. So a null default traditionally goes with null listed first. Allowed promotions: int → long/float/double, long → float/double, float → double, string ↔ bytes. A writer's enum symbol that the reader lacks is an error, unless the reader's enum declares a default symbol (Avro 1.9+).`,
      ex: `The book's writer schema has <code>union { null, long } favoriteNumber = null;</code>. Suppose a reader schema adds <code>union { null, string } photoUrl = null</code>. It reads every old record with photoUrl = null. A reader schema that adds <code>string email</code> with no default rejects them all.`,
      section: "avro",
    },
    {
      id: "avro-object-container-file",
      term: "Avro object container file",
      def: `Avro's file format. It starts with a header: the magic bytes <code>Obj</code> plus version byte 1, then a metadata map. The map includes the writer's schema (<code>avro.schema</code>) and the compression codec (<code>avro.codec</code>). After the header come blocks of records, separated by a 16-byte sync marker.`,
      problem: `Avro bytes can't be decoded without the writer's schema. Storing it once per file makes large files self-describing at almost no per-record cost, and the sync markers let Hadoop split files for parallel processing.`,
      why: `One schema per file means generic tools can open any file without a registry. Blocks can be compressed with the codec named in the header: deflate, snappy, zstandard and others. The sync markers let a reader start in the middle of a file and find the next block boundary. That is how Hadoop and Spark split one file across many tasks. A dump is written once with one schema, so container files are the natural format for database snapshots and data-lake archives. When the goal is columnar analytics, Parquet (ch3) takes their place.`,
      ex: `<code>avro-tools getschema users.avro</code> prints the schema embedded in a file's header, and <code>avro-tools tojson users.avro</code> dumps its records. Apache Iceberg's manifest lists and manifests are Avro container files.`,
      section: "avro",
    },

    // --- merits-of-schemas ---
    {
      id: "schema-registry",
      term: "Schema registry",
      def: `A service that stores every version of each <strong>subject</strong>'s schema and gives each version a numeric ID. A subject is the name that a series of schema versions is filed under, usually one per topic, such as <code>orders-value</code>. Producers register their schema and prefix each message with 5 bytes: a <strong>magic byte 0x00 plus a 4-byte big-endian schema ID</strong>. Consumers fetch the schema for an ID once and cache it. Whenever a new version is registered, the registry enforces the subject's <strong>compatibility mode</strong>. Confluent's registry supports Avro, Protobuf and JSON Schema.`,
      problem: `Embedding a full schema in each message would dwarf the payload, and nothing stopped teams from shipping incompatible schemas.`,
      why: `It turns "please don't break consumers" into a check that runs before a bad message can be produced. It also makes the schema documentation that can't go stale, because consumers need it to decode. For Avro, it answers "where does the writer's schema come from?" for streams, at 5 bytes per message. The registry is also critical infrastructure. While it is down, consumers can't decode a schema ID they haven't cached. And the compatibility mode must match the order in which you deploy producers and consumers.`,
      ex: `Confluent Schema Registry has BACKWARD as its default mode, and has supported Protobuf and JSON Schema since Confluent Platform 5.5 (2020). AWS Glue Schema Registry and Apicurio Registry follow the same model. With Confluent's default naming strategy, a topic's value schemas live under the subject <code>&lt;topic&gt;-value</code>.`,
      section: "merits-of-schemas",
    },
    {
      id: "compatibility-modes",
      term: "Schema compatibility modes",
      def: `Registry rules that check each new schema version before it can be used. <strong>BACKWARD</strong> means new readers can read data written with the previous schema, so you upgrade consumers first. <strong>FORWARD</strong> means previous readers can read new data, so you upgrade producers first. <strong>FULL</strong> means both, so you can upgrade in any order. The <strong>_TRANSITIVE</strong> variants check against all earlier versions, not just the previous one. NONE disables the checks.`,
      problem: `Without an automated check, an incompatible schema is discovered only when consumers start failing in production.`,
      why: `A mode is really a deploy order. BACKWARD (Confluent's default) lets you delete fields and add optional ones, and requires upgrading consumers first. FORWARD lets you add fields and delete optional ones, and requires upgrading producers first. FULL allows only adding and deleting optional fields, and then any order works. The transitive variants matter because logs retain history. A consumer replaying a topic from the beginning reads every past version, while a plain BACKWARD check compares only against the latest one. NONE turns the safety net off.`,
      ex: `<code>PUT /config/orders-value</code> with <code>{"compatibility": "FULL_TRANSITIVE"}</code> requires every future schema for that subject to be able to read all earlier versions, and to be readable by them. CI can call <code>POST /compatibility/subjects/orders-value/versions/latest</code> to test a proposed schema before it is merged.`,
      section: "merits-of-schemas",
    },

    // --- dataflow-databases ---
    {
      id: "dataflow-through-databases",
      term: "Dataflow: through databases",
      def: `One process encodes data and writes it to a database. A later process reads and decodes it. That process might run the same code or a different version. Writing is <strong>sending a message to your future self</strong>, so you need backward compatibility. During a rolling upgrade, old code also reads, and rewrites, values written by new code. So you often need forward compatibility too.`,
      problem: `The database decouples writer and reader in time, and data outlives the code that wrote it.`,
      why: `One table can hold values written 5 milliseconds ago and 5 years ago, by many different code versions. Rewriting all of it for every schema change (a migration) is slow and risky on large datasets. So databases make simple changes cheap. Adding a nullable column doesn't rewrite old rows, which simply read as NULL.<br><br>The subtle hazard is losing data rather than failing to read it. Suppose old code decodes an encoded value into its own model and writes the <em>whole</em> value back. Examples are a document replaced in full, a blob in a key-value store or cache, and a GET-modify-PUT. Any fields the old code doesn't know are silently dropped. A relational UPDATE that names only the columns old code knows leaves the new columns alone. Archival dumps are written once with the latest schema, so Avro container files or Parquet suit them.`,
      ex: `PostgreSQL 11 made <code>ADD COLUMN</code> with a non-volatile default a catalog-only change, and MySQL 8.0.12 added <code>ALGORITHM=INSTANT</code> for adding columns. LinkedIn's Espresso stores Avro records tagged with their schema version and uses Avro's resolution rules, so the whole database appears to have one schema. A MongoDB collection routinely holds documents in several historical shapes.`,
      section: "dataflow-databases",
    },
    {
      id: "unknown-field-preservation",
      term: "Unknown-field preservation",
      def: `Unknown-field preservation means that code which decodes a record with fields it doesn't know, and later re-encodes the whole record, writes those fields back unchanged. Protobuf libraries do this (proto3 again since 3.5, 2017). Typed JSON mappers and hand-written model objects usually don't.`,
      problem: `Suppose old code decodes an encoded record (a document, a blob, an API response) into its own model object and saves the whole object. It silently deletes any fields added by newer versions. This happens during rolling upgrades and after rollbacks.`,
      why: `It closes the gap between "old code can read new data" and "old code doesn't destroy new data". Ignoring a field is not the same as preserving it. Format support is necessary but not sufficient, because application layers often copy only the fields they know. Examples are DTOs (data transfer objects), ORMs over JSON columns, typed mappers and load-modify-replace document code. There are two fixes. One is to preserve unknown fields end to end. The other is to stop rewriting whole records: update one column, or send a JSON merge patch or a field mask. Either way, deploy a version that preserves a field before any version writes it.`,
      ex: `Protobuf message objects carry unknown fields through parse and serialize. In Jackson, <code>@JsonAnySetter</code> and <code>@JsonAnyGetter</code> can capture and re-emit extra properties. Google's APIs take a <code>FieldMask</code> in update requests, and JSON Merge Patch (RFC 7396) sends only the fields that changed.`,
      section: "dataflow-databases",
    },
    {
      id: "expand-contract",
      term: "Expand/contract (parallel change)",
      def: `Making a breaking change as a series of compatible steps. First add the new field or column (expand). Then write to both, backfill old rows, move readers over and stop writing the old one. Finally remove it (contract).`,
      problem: `A one-step rename or type change breaks whichever version is still running during a rolling deploy or after a rollback.`,
      why: `Each deploy is compatible with the version before it and the one after it, so rolling deploys and rollbacks stay safe at every step. It costs several deploys and a backfill. The contract step must wait until no running version, including the rollback target, still reads the old field. Backfills should run in small, throttled batches to avoid long locks and replication lag.`,
      ex: `Danilo Sato's ParallelChange article on Martin Fowler's site names the three phases expand, migrate, contract. Stripe's 2017 post "Online migrations at scale" describes a dual-writing migration in four phases: dual write, move reads, move writes, remove the old data. For large MySQL tables, online schema-change tools such as GitHub's gh-ost perform the table copies without blocking writes.`,
      section: "dataflow-databases",
    },

    // --- dataflow-services ---
    {
      id: "dataflow-through-services",
      term: "Dataflow: through services (REST/RPC)",
      def: `Clients such as browsers, mobile apps and other services send requests to a server's API and wait for responses. A database accepts arbitrary queries. A service instead exposes an <strong>application-specific API</strong>, whose inputs and outputs are fixed by its business logic. That restriction is called encapsulation.<br><br>There are three main styles. <strong>REST</strong> is an architectural style (Fielding, 2000), not a protocol. It builds on HTTP's features: URLs for resources, caching, authentication and content negotiation. It is often described with OpenAPI. <strong>SOAP</strong> is an XML-based protocol described with WSDL and the WS-* standards. <strong>RPC frameworks</strong> include gRPC, Thrift, Avro RPC, Finagle and Rest.li. gRPC runs over HTTP/2, and Thrift is often used over raw TCP. RPC doesn't have to mean HTTP.`,
      problem: `Independently deployed services must tolerate old and new clients, and making network calls look local hides their failures.`,
      why: `Servers are usually upgraded before clients. So <strong>requests need backward compatibility</strong>, meaning the new server reads old clients' requests. And <strong>responses need forward compatibility</strong>, meaning old clients read the new server's responses. Compatibility is inherited from the encoding: gRPC and Thrift follow their tag rules, and JSON follows conventions. Adding optional request parameters and new response fields is safe only if client decoders ignore unknown fields and enum values. Jackson's defaults don't do that. Across organizations the provider can't force anyone to upgrade, so old API versions must keep working for a long time, perhaps forever.`,
      ex: `Internal microservices commonly use gRPC with Protobuf contracts, while public APIs are usually JSON over HTTP. Stripe pins each account to the API version that was current at its first request. GitHub selects REST API versions with an <code>X-GitHub-Api-Version</code> header. The first version is 2022-11-28.`,
      section: "dataflow-services",
    },
    {
      id: "rpc-location-transparency",
      term: "RPC and location transparency",
      def: `Remote procedure call frameworks make a network request look like a local function call. The abstraction leaks. Network calls can be lost, time out with an unknown outcome, run twice when retried and take wildly variable time. Every argument must also be encoded.`,
      problem: `Programmers wanted to call remote services as easily as local methods. Hiding the network also hid its failure modes, so code broke in ways local calls never do.`,
      why: `A network call differs from a local one in six ways. First, the request or response can be lost, and the remote machine can be slow or down. Second, a timeout is a new outcome that tells you nothing about what happened. Third, a retry may perform the action twice if only the response was lost. Fourth, latency is far higher and wildly variable. Fifth, every argument must be encoded into bytes, so there are no pointers and large objects are expensive. Sixth, the two sides may use different languages, so types must be translated. JavaScript's 2^53 limit is one example.<br><br>Modern frameworks make the network explicit instead. They offer futures and promises (Finagle, Rest.li), deadlines and cancellation that propagate down call chains, streaming, and service discovery (gRPC). Part of REST's appeal is that it doesn't pretend. Lost requests and timeouts are explored hands-on in <a href="#/ch8/learn/unreliable-networks">ch8</a>, and end-to-end deduplication in <a href="#/ch12/learn/end-to-end-argument">ch12</a>.`,
      ex: `"A Note on Distributed Computing" (Waldo, Wyant, Wollrath and Kendall, Sun Microsystems, 1994) argued that latency, memory access, partial failure and concurrency make remote objects fundamentally different from local ones. CORBA, DCOM, Java RMI and EJB each learned that lesson the hard way. Stripe's <code>Idempotency-Key</code> header makes a retried charge return the first request's result instead of charging twice.`,
      section: "dataflow-services",
    },
    {
      id: "api-versioning",
      term: "Service API versioning",
      def: `Running several incompatible versions of a service API side by side. The version can be in the URL, in a request header, or pinned per client account (Stripe-style dates). Each version is usually translated to one internal model at the edge. Additive changes, such as new optional parameters and new response fields, normally go to every version. So clients must still tolerate them.`,
      problem: `Providers of public APIs can't force clients to upgrade, so any breaking change without versioning breaks someone's integration.`,
      why: `Versions let you make breaking changes without breaking anyone. Breaking changes include new required parameters, renames, type changes, removals and changed meanings. But every version is a contract you have to keep running. Translating versions at the edge keeps the core on one model instead of version branches everywhere. Some changes can't be translated back, such as a new state that old clients have no word for. So the line between additive and breaking must be drawn deliberately.<br><br>Removals need per-client usage telemetry and a deprecation window, because otherwise you can't see who reads a field. And since additive changes reach every version, the contract must tell clients to ignore unknown fields and treat enums as open-ended.`,
      ex: `Stripe pins accounts to dated versions (such as 2017-05-25) and allows a per-request <code>Stripe-Version</code> override. It implements old versions as small version-change modules that transform responses back into older shapes. GitHub uses dated versions in the <code>X-GitHub-Api-Version</code> header. Many APIs put <code>/v1</code> in the URL. GraphQL APIs usually avoid versions by marking fields <code>@deprecated</code> and removing them once usage drops.`,
      section: "dataflow-services",
    },

    // --- dataflow-messages ---
    {
      id: "dataflow-async-messaging",
      term: "Dataflow: async messaging",
      def: `Sending a message to another process through an intermediary, a <strong>message broker</strong>, that stores it temporarily. A broker is also called a message queue or message-oriented middleware. Messaging sits between RPC, which delivers to another process with low latency, and databases, where an intermediary holds the data. Communication is usually <strong>one-way and asynchronous</strong>. The sender doesn't wait for delivery, and any reply travels on a separate channel such as a reply queue.`,
      problem: `Synchronous calls couple sender and receiver in availability, addressing and speed: if the receiver is down, slow or moved, the sender suffers.`,
      why: `A broker does several jobs for you. It buffers messages while the recipient is down or overloaded, and it redelivers to a consumer that crashed. It spares the sender from knowing the recipient's address, which is useful when VMs come and go. It can also fan one message out to several consumers, and it decouples the sender logically from whoever consumes.<br><br>Brokers carry bytes plus metadata, so compatibility is still your job. With backward- and forward-compatible encodings, producers and consumers can be deployed in any order. Consumers that republish must preserve unknown fields. Log-based brokers such as Kafka retain history, so a replaying consumer meets every schema version still retained. Broker semantics are covered in <a href="#/ch11/learn/messaging-systems">ch11</a>.`,
      ex: `RabbitMQ, ActiveMQ, NATS and Apache Kafka are open-source brokers. TIBCO and IBM MQ are long-established commercial ones. Kafka was built at LinkedIn and open-sourced in 2011. It retains messages for a configurable period, so old formats must stay readable for as long as they're retained. CloudEvents (CNCF, 1.0 in 2019) standardizes envelope metadata such as <code>id</code>, <code>source</code> and <code>type</code>.`,
      section: "dataflow-messages",
    },
    {
      id: "actor-model",
      term: "Actor model",
      def: `A programming model for concurrency. It avoids threads, locks and shared memory. Instead, logic lives in <strong>actors</strong>. Each actor has private state and <strong>processes one message at a time</strong> from a mailbox. Actors communicate only by sending asynchronous messages, and delivery is not guaranteed. Distributed actor frameworks use the same mechanism across machines. They encode, send and decode messages transparently.`,
      problem: `Threads, locks and shared memory make concurrent code error-prone. Actors encapsulate state and communicate only through messages.`,
      why: `Location transparency works better here than in RPC. The model already assumes messages can be lost even locally, so moving an actor to another node adds latency but breaks no assumption the code relied on. A distributed actor framework is essentially a broker and the actor model in one. So rolling upgrades still need compatible message encodings. In the book's 2017 snapshot, compatibility was a weak spot. Akka used Java serialization by default, which has no forward or backward compatibility, unless you plugged in Protocol Buffers. Orleans' default format didn't support rolling upgrades, so you deployed a new cluster and moved traffic. And changing Erlang record schemas was hard.`,
      ex: `Akka 2.6 (2019) disabled Java serialization by default in favor of Jackson or Protobuf serializers. After Akka's 2022 license change, the community fork became Apache Pekko. Newer Orleans releases ship a serializer designed to tolerate type changes. Orleans ran services for Halo 4 and Halo 5. Erlang/OTP underpins WhatsApp's backend. Its hot code loading keeps two versions of a module in memory at once. Erlang maps arrived in OTP 17 (2014).`,
      section: "dataflow-messages",
    },
  ],

  // ------------------------------------------------------------------
  // CHEATSHEET
  // ------------------------------------------------------------------
  cheatsheet: [
    {
      title: "Encoding formats compared",
      type: "table",
      headers: ["Format", "How fields are identified", "Self-describing?", "Example size", "Schema evolution", "Best fit"],
      rows: [
        ["Language-specific (pickle, Java Serializable, Ruby Marshal)", "Class and field names of one language's runtime", "Only to the same language (often the same library version)", "Not measured. Java's is notoriously bloated", "Brittle: serialVersionUID mismatches, renamed classes break old data", "Transient, trusted, same-language data only. Untrusted input risks remote code execution (RCE)"],
        ["JSON / XML", "Field names in every record", "Names and structure: yes. Types: no (JSON has no int/float split, XML numbers look like strings)", `<span style="overflow-wrap:normal;word-break:normal">JSON 81 B (no whitespace)</span>`, "By convention: readers ignore unknown fields; optional JSON Schema / XML Schema", "Public APIs, browsers, config, cross-organization interchange"],
        ["CSV", "Column position (optional header row)", "Barely: header names, no types", "Not measured", "Manual; adding a column breaks positional readers", "Spreadsheet exports, simple bulk interchange"],
        ["MessagePack / BSON", "Field names in every record", "Yes, with richer types (int vs float, binary; BSON adds dates, int64, Decimal128, ObjectId)", `<span style="overflow-wrap:normal;word-break:normal">MessagePack 66 B</span>`, "Same as JSON: no schema", "JSON's data model in binary; MongoDB's storage format (BSON)"],
        ["Thrift", "Numeric tags + type", "No: only tags, no names, so you need the schema", "Binary 59 B / Compact 34 B", "New optional fields with new tags; never reuse tags", "Cross-language RPC (Meta's fbthrift)"],
        ["Protocol Buffers", "Numeric tags + wire type", "No: <code>--decode_raw</code> shows tags and wire types, not names", "33 B", "Same tag rules; unknown fields preserved (proto3 since 3.5)", "gRPC services, mobile clients, internal storage"],
        ["Avro", "Position in the writer's schema, resolved by name into the reader's", "Individual records: no. Object container files: yes (schema in the header)", "32 B", "Add/remove only fields with defaults; reader aliases (backward only)", "Hadoop/data-lake files, Kafka with a registry, machine-generated schemas (database dumps, change data capture or CDC)"],
      ],
      note: "Sizes (B = bytes) are for the book's example record {userName: 'Martin', favoriteNumber: 1337, interests: ['daydreaming', 'hacking']}, before compression. General-purpose compression narrows the gaps. It can't fix types or parse cost.",
    },
    {
      title: "JSON traps",
      type: "note",
      body: `<ul>
<li><strong>Big integers</strong>: JavaScript and many other parsers decode numbers as IEEE-754 doubles. Integers above 2^53 (9,007,199,254,740,992) can't all be represented. <code>JSON.parse("9007199254740993")</code> returns 9007199254740992, and 1050118621198921728 prints as 1050118621198921700. <strong>Send 64-bit IDs as strings.</strong> The JSON spec sets no precision limit, but parsers do.</li>
<li><strong>No binary type</strong>: Base64 turns every 3 bytes into 4 characters (+33%), and the docs must say which strings are Base64.</li>
<li><strong>No int/float distinction</strong> and no standard for dates, decimals or units: name fields with units (<code>timeout_ms</code>) and document types.</li>
<li><strong>Schemas are optional</strong>, so every consumer's parsing code becomes the de facto schema.</li>
<li><strong>Enums are strings in disguise</strong>: strict decoders (Swift Codable enums, Jackson's default) throw on a value they don't know.</li>
</ul>`,
    },
    {
      title: "Where the bytes go (book's example record)",
      type: "table",
      headers: ["Format", `<span style="overflow-wrap:normal;word-break:normal">Bytes</span>`, "Field identity", "favoriteNumber 1337", "Strings and lists"],
      rows: [
        ["JSON", "81", "Quoted names: 31 of the 81 bytes", "4 ASCII digits", "Quoted text; list in [ ]"],
        [`<span style="overflow-wrap:normal;word-break:normal">MessagePack</span>`, "66", "Names as fixstr (a short-string type): still 31 name bytes", "cd 05 39 (uint16)", "1-byte headers for short strings (fixstr) and arrays (fixarray)"],
        ["Thrift Binary", "59", "Type byte + 2-byte tag per field", "8 fixed bytes", "4-byte lengths; list = element type + 4-byte count"],
        ["Thrift Compact", "34", "1 byte: tag delta from the previous field (high 4 bits) + type (low 4 bits)", "f2 14 (zigzag varint)", "Varint lengths; list header (size &lt;&lt; 4) | type"],
        ["Protobuf", "33", "1-byte key per occurrence: (tag &lt;&lt; 3) | wire type", "b9 0a (plain varint)", "Varint lengths; repeated field = key repeated per element"],
        ["Avro", "32", "None: values in the writer's schema order", "02 f2 14 (union branch 1, then zigzag varint)", "Zigzag-varint lengths; array = block count + items + 00"],
      ],
      note: "The big win over JSON comes from dropping names (81 → 33). Dropping tags too (33 → 32) matters far less for size than for how evolution works.",
    },
    {
      title: "Protobuf wire format in one box",
      type: "note",
      body: `<p><span class="formula">key = (field_number &lt;&lt; 3) | wire_type</span></p>
<p><span class="formula">zigzag(n) = (n &lt;&lt; 1) ^ (n &gt;&gt; 63)</span></p>
<ul>
<li>Wire types: <strong>0 VARINT</strong> (int32/64, uint, sint, bool, enum), <strong>1 I64</strong> (fixed64, double), <strong>2 LEN</strong> (string, bytes, messages, packed repeated), <strong>5 I32</strong> (fixed32, float). Types 3 and 4 are deprecated groups.</li>
<li>0x0a = field 1, LEN; 0x10 = field 2, VARINT; 0x1a = field 3, LEN.</li>
<li>Field numbers 1–15 take a 1-byte key, and 16–2047 take two bytes. The maximum is 2^29 − 1. Numbers 19000–19999 are reserved by the implementation.</li>
<li>Varint: 7 bits per byte, least-significant group first, and the high bit means more bytes follow. 1337 → <code>b9 0a</code>.</li>
<li>Zigzag: 0→0, −1→1, 1→2, −2→3. So 1337 → 2674 → <code>f2 14</code> (used by Avro, Thrift Compact and Protobuf sint).</li>
<li>int64 −1 = 10-byte varint; sint64 −1 = 1 byte.</li>
<li>Thrift Compact field header: (delta &lt;&lt; 4) | type when the delta is 1–15. So 0x18 means the next field, type 8 (binary/string).</li>
</ul>`,
    },
    {
      title: "Schema evolution rules (tag-based formats)",
      type: "list",
      items: [
        "<strong>Adding a field</strong>: give it a new tag and make it optional (or give it a default). Old code skips it, new code defaults it: both directions work.",
        "<strong>Removing a field</strong>: only optional fields. Then reserve its number and name (<code>reserved 2; reserved \"favorite_number\";</code>).",
        "<strong>Required fields</strong>: never add one, because that breaks backward compatibility (old data lacks it). Never remove one, because that breaks forward compatibility (old readers insist on it). Changing required → optional is unsafe while old readers that require the field still exist. proto3 dropped <code>required</code>.",
        "<strong>Renaming</strong>: free on the wire in Thrift and Protobuf, though it breaks the JSON mapping and any code using the old name. In Avro, use reader aliases, which are backward-compatible only.",
        "<strong>Changing types</strong>: Protobuf int32 → int64 is readable by new code but truncated by old code (5,000,000,000 → 705,032,704). sint and int are not interchangeable. Avro allows only promotions: int → long/float/double, long → float/double, float → double, string ↔ bytes.",
        "<strong>Never reuse or renumber tags</strong> (or enum numbers). Reserve deleted numbers and names.",
        "<strong>Protobuf optional → repeated</strong> is allowed for strings, bytes and messages only. Old readers keep the last element, and messages merge. Don't use it for numeric, bool or enum fields, which are packed by default in proto3.",
        "<strong>Every pair of versions that can coexist</strong> (including stored data and rollback targets) must be compatible, not just the latest pair.",
      ],
    },
    {
      title: "proto2 vs proto3",
      type: "table",
      headers: ["", "proto2", "proto3 (2016)"],
      rows: [
        ["required", "Allowed (a runtime check; doesn't change the bytes)", "Removed"],
        ["Field presence for scalars", "Always tracked (has_ accessors)", "None: an unset field reads as 0, '' or false, unless marked optional (3.15+, 2021)"],
        ["Custom defaults", "[default = x]", "Zero values only"],
        ["Unknown fields", "Preserved", "Dropped at first; preserved again since 3.5 (2017)"],
        ["Enums", "Closed: an unknown value is parked in the unknown fields (C++/Java), and the field reads its default", "Open: raw number kept (Java exposes UNRECOGNIZED); first value must be 0"],
        ["Repeated numerics", "Unpacked unless [packed = true]", "Packed by default"],
      ],
      note: "Protobuf Editions (starting with edition 2023) replace the proto2/proto3 switch with per-feature settings. The wire format is unchanged.",
    },
    {
      title: "Same change, two formats",
      type: "table",
      headers: ["Change", "Protobuf: backward (new reads old)", "Protobuf: forward (old reads new)", "Avro: backward (new reads old)", "Avro: forward (old reads new)"],
      rows: [
        ["Add optional field (new tag / with default)", "OK: new code uses the default", "OK: skipped, kept as unknown", "OK: reader's default", "OK: ignored"],
        ["Add field without default (proto2 required)", "Breaks: old data lacks it", "OK: skipped", "Breaks: no value, no default", "OK: ignored"],
        ["Remove optional field (with default)", "OK: tag skipped", "OK: old reader sees it unset", "OK: ignored", "OK: old reader uses its default"],
        ["Remove required field (no default)", "OK: tag skipped", "Breaks: old reader requires it", "OK: ignored", "Breaks: old reader has no value, no default"],
        ["Rename", "OK on the wire (but the JSON mapping and code break)", "OK on the wire", "OK only with an alias in the reader", "Breaks: old reader can't find its name (or silently reads its default)"],
        ["Reuse a tag / name for a new meaning", "Corrupts silently", "Corrupts silently", "Same problem if a name is reused", "Same problem if a name is reused"],
        ["int32 → int64 (Avro int → long)", "OK", "Truncates large values silently", "OK: promotion", "Error: Avro can't narrow long to int"],
        ["Add union branch / oneof member", "OK", "Old code sees the oneof as unset", "OK", "Error when the new branch is written"],
        ["Add enum value", "OK", "proto2: reads the default; proto3: keeps the raw number", "OK", "Error unless the reader's enum has a default symbol (Avro 1.9+)"],
        ["Single value → repeated / array", "OK (strings, bytes, messages only)", "Last element wins (messages merge); unsafe for numerics", "Error: no conversion", "Error: no conversion"],
      ],
    },
    {
      title: "Avro schema resolution in one breath",
      type: "list",
      items: [
        "Decode with the <strong>writer's</strong> schema, then resolve <strong>by name</strong> into the reader's. Field order is irrelevant.",
        "Writer-only field → ignored. Reader-only field → reader's default. No default → error.",
        "Rule: add or remove only fields with defaults. Adding one without a default breaks backward compatibility, and removing one without a default breaks forward compatibility.",
        "Null is explicit: <code>union { null, long } x = null</code>. A union's default must match its first branch, so null goes first. Avro 1.12 relaxes this to the first matching branch.",
        "Aliases belong to the reader, so they are backward-compatible only. A new union branch is backward-only too.",
        "Promotions only: int → long/float/double, long → float/double, float → double, string ↔ bytes.",
        "Unknown enum symbol → error unless the reader's enum declares a default (Avro 1.9+).",
        "Decoding with the wrong writer's schema may not fail loudly: it can yield garbage values. Identify the writer's schema exactly, and never guess.",
      ],
    },
    {
      title: "Where Avro's writer schema comes from",
      type: "list",
      items: [
        "<strong>Object container file</strong>: once per file, in the header (<code>Obj</code> + 1, metadata with <code>avro.schema</code> and <code>avro.codec</code>, then blocks separated by a 16-byte sync marker).",
        "<strong>Database of individually written records</strong>: a schema version number prefixed to each record, plus a table of versions (LinkedIn's Espresso).",
        "<strong>Network connection</strong>: negotiated once at connection setup (Avro RPC).",
        "<strong>Message streams</strong>: a registry ID per message (Kafka: 0x00 + 4-byte schema ID).",
      ],
    },
    {
      title: "Schema registry compatibility modes",
      type: "table",
      headers: ["Mode", "Guarantees", "Allowed changes", "Checked against", "Upgrade first"],
      rows: [
        ["BACKWARD (default)", "New schema reads data written with the previous one", "Delete fields, add optional fields", "Latest version", "Consumers"],
        [`<span style="overflow-wrap:normal;word-break:normal">BACKWARD_TRANSITIVE</span>`, "New schema reads data from every earlier version", "Same as BACKWARD", "All versions", "Consumers"],
        ["FORWARD", "Previous schema reads data written with the new one", "Add fields, delete optional fields", "Latest version", "Producers"],
        [`<span style="overflow-wrap:normal;word-break:normal">FORWARD_TRANSITIVE</span>`, "Every earlier schema reads new data", "Same as FORWARD", "All versions", "Producers"],
        ["FULL", "Both directions", "Add or delete optional fields only", "Latest version", "Any order"],
        [`<span style="overflow-wrap:normal;word-break:normal">FULL_TRANSITIVE</span>`, "Both directions with every version", "Add or delete optional fields only", "All versions", "Any order"],
        ["NONE", "Nothing", "Anything", "Nothing", "Coordinate by hand"],
      ],
      note: "Kafka wire format: magic byte 0x00 + 4-byte big-endian schema ID + payload. Use a transitive mode when consumers may replay retained history.",
    },
    {
      title: "Choosing a format",
      type: "table",
      headers: ["Situation", "Reach for", "Why"],
      rows: [
        ["Public web API, browser clients, third parties", "JSON over HTTP + OpenAPI; IDs as strings", "Universal tooling and debuggability; the reader may be anyone"],
        ["Internal service-to-service calls", "Protobuf + gRPC", "Typed contracts, generated code, compact bytes, deadlines and streaming"],
        ["Event streams shared by many teams", "Avro or Protobuf + schema registry (transitive mode)", "Automated compatibility checks; consumers replay history"],
        ["Database dumps, change data capture (CDC), machine-generated schemas", "Avro", "No hand-assigned tags; regenerate the schema and resolve by name"],
        ["Data-lake files for batch jobs", "Avro container files (row) or Parquet (columnar analytics)", "Self-describing files that generic tools can open"],
        ["Mobile clients on slow networks", "Protobuf (plan for unknown enum values)", "Small payloads; old app versions live for months"],
        ["Zero-copy reads, memory-mapped data", "FlatBuffers, Cap'n Proto", "No separate decode step"],
        ["Cache of your own objects", "Still a language-neutral format", "Deploys change classes, and with a language-specific format anyone who can write to the cache could run code"],
      ],
    },
    {
      title: "Dataflow modes",
      type: "table",
      headers: ["Mode", "Coupling", "Compatibility needed", "Common formats", "Examples"],
      rows: [
        [`<span style="overflow-wrap:normal;word-break:normal">Database</span>`, "In time: data outlives the code that wrote it", "Both directions plus unknown-field preservation on whole-record writes", "Engine's own row format; JSON/BSON documents; Avro or Protobuf blobs", "PostgreSQL, MongoDB, Espresso, Redis as a cache"],
        [`<span style="overflow-wrap:normal;word-break:normal">Services (REST/RPC)</span>`, "Synchronous: both sides up at the same time", "Servers upgrade first: backward-compatible requests and forward-compatible responses. External clients need long-lived versions.", "JSON over HTTP; Protobuf over gRPC; Thrift", "Public REST APIs, gRPC microservices"],
        [`<span style="overflow-wrap:normal;word-break:normal">Async messages (broker)</span>`, "Loose in time and space: broker buffers, sender doesn't know the receiver", "Both directions so producers and consumers deploy in any order, plus replay of retained history", "Avro or Protobuf with a registry; JSON", "Kafka, RabbitMQ, SQS, NATS"],
        [`<span style="overflow-wrap:normal;word-break:normal">Distributed actors</span>`, "Asynchronous messages to actor addresses, local or remote", "Both directions for rolling upgrades", "Framework-specific: Akka (Java serialization by default in 2017; Jackson/Protobuf since 2.6), Orleans (custom), Erlang term format", "Akka / Pekko, Orleans, Erlang/OTP"],
      ],
    },
    {
      title: "Where unknown fields get lost",
      type: "note",
      body: `<p>Fields disappear on <strong>whole-record rewrites of encoded values</strong> by code that doesn't know them. It happens to a document replaced in full, or to a JSON or Protobuf blob in a key-value store or cache. It also happens in a GET-modify-PUT through an API, and in a stream processor that consumes, transforms and republishes.</p>
<p>They <strong>don't</strong> disappear on a relational UPDATE that names only the columns the old code knows.</p>
<p><strong>Fix</strong>: preserve unknown fields end to end, or write only what changed. Protobuf preserves them by default, and you can configure JSON mappers to keep extra properties. To write only what changed, use a column UPDATE, a JSON merge patch or a field mask. Deploy the preserving version before any version writes the field. And remember that a rollback reintroduces old code against new data.</p>`,
    },
    {
      title: "Expand/contract checklist",
      type: "list",
      ordered: true,
      items: [
        "<strong>Expand</strong>: add the new column or field (nullable, or with a default). Instant in PostgreSQL 11+ for non-volatile defaults and MySQL 8.0.12+ with ALGORITHM=INSTANT.",
        "<strong>Dual write</strong>: deploy code that writes both and reads the new one, falling back to the old.",
        "<strong>Backfill</strong> old rows in small, throttled batches (no single giant transaction).",
        "<strong>Switch reads</strong> to the new field. Verify the backfill is complete and stays complete.",
        "<strong>Stop writing the old field</strong> once no running version, including the rollback target, reads it.",
        "<strong>Contract</strong>: remove the old field after the rollback window has closed.",
        "Each step must be compatible with its predecessor and successor, because adjacent versions run side by side.",
      ],
    },
    {
      title: "A network call is not a local call",
      type: "list",
      items: [
        "The request or the response can be lost. The remote node can be slow or down.",
        "A timeout is an outcome with no information: it may or may not have happened.",
        "Retries may execute the action twice unless it is idempotent (safe to repeat) or deduplicated (idempotency keys).",
        "Latency is far higher and wildly variable.",
        "Every argument must be encoded into bytes: no pointers, and big objects are expensive.",
        "The two sides may be in different languages, so types must be translated (JavaScript's 2^53 integers).",
        "Hands-on: <a href=\"#/ch8/learn/unreliable-networks\">ch8</a> (lost requests and timeouts) and <a href=\"#/ch12/learn/end-to-end-argument\">ch12</a> (end-to-end deduplication).",
      ],
    },
    {
      title: "API changes vs old clients",
      type: "list",
      items: [
        "<strong>Servers deploy first</strong>, so requests need backward compatibility and responses need forward compatibility.",
        "<strong>Additive</strong> (optional request parameters, new response fields, new endpoints, often new enum values) ships to every version and is safe only if clients ignore what they don't know. Jackson fails on unknown properties by default. Swift Codable throws on unknown enum values.",
        "<strong>Breaking</strong> (new required parameters, renames, type changes, removals, changed meaning) needs a new version or an edge transform.",
        "<strong>Versioning options</strong>: a URL (/v1), a request header, or per-account pinned dates with a per-request override (Stripe). Translate at the edge so the core keeps one model.",
        "<strong>Removals</strong> need per-client usage telemetry and a deprecation window.",
        "Publish tolerance rules (ignore unknown fields, treat enums as open-ended) in the contract from day one.",
      ],
    },
    {
      title: "Numbers to remember",
      type: "list",
      items: [
        "Book's example record: JSON <strong>81</strong> bytes, MessagePack <strong>66</strong>, Thrift Binary <strong>59</strong>, Thrift Compact <strong>34</strong>, Protobuf <strong>33</strong>, Avro <strong>32</strong>.",
        "<strong>2^53</strong> = 9,007,199,254,740,992; <code>Number.MAX_SAFE_INTEGER</code> = 2^53 − 1.",
        "Base64: 3 bytes → 4 characters = <strong>+33%</strong>.",
        "Kafka/Confluent prefix: <strong>5 bytes</strong> (magic 0x00 + 4-byte schema ID).",
        "Protobuf field numbers: 1–15 → 1-byte key; max 2^29 − 1; 19000–19999 reserved.",
        "int32 truncation: 5,000,000,000 → <strong>705,032,704</strong>.",
        "Varint: 1337 → b9 0a; zigzag: 1337 → 2674 → f2 14; Protobuf int64 −1 = 10 bytes.",
        "Avro container file: magic <code>Obj</code> + 1; 16-byte sync marker.",
        "BSON document limit: 16 MB.",
        "Knight Capital (2012): 7 of 8 servers updated, about 45 minutes, more than $440 million lost.",
      ],
    },
  ],

  // ------------------------------------------------------------------
  // INTERVIEW (grouped by section order)
  // ------------------------------------------------------------------
  interview: [
    // --- why-encoding ---
    {
      id: "q01",
      q: "What is schema evolution and why does it matter?",
      diff: "medium",
      section: "why-encoding",
      a: `<p><strong>Schema evolution</strong> means changing the shape of your data while old data and the code that expects it are still around. You might add, remove, rename or change the type of a field. Each version of the code should keep working with any version of the data it can encounter.</p>
<p>You can't avoid it:</p>
<ul>
<li><strong>Rolling deploys</strong> upgrade a few servers at a time. A Kubernetes Deployment's default RollingUpdate allows 25% surge and 25% unavailable. So v1 and v2 can share a database, caches and queues for minutes or hours.</li>
<li><strong>Clients you don't control</strong>: mobile apps and partner integrations update months later, or never.</li>
<li><strong>Data outlives code</strong>. Today's code still has to read rows from 2019, weeks of messages in a Kafka topic, and archived Avro or Parquet files.</li>
<li><strong>Rollbacks</strong>: rolling back code never rolls back the data the new code already wrote.</li>
<li><strong>Team independence</strong>: producers and consumers owned by different teams can't upgrade in lockstep.</li>
</ul>
<p>You need compatibility in both directions. With <strong>backward compatibility</strong>, new code can read old data. With <strong>forward compatibility</strong>, old code can read new data by ignoring fields it doesn't know and ideally keeping them for later.</p>
<p>In Protobuf and Thrift, add optional fields with fresh tags and never reuse a tag. In Avro, add or remove only fields with defaults. Avro matches fields by name between the schema that wrote the data and the one reading it. With JSON, readers agree to tolerate missing fields and ignore unknown ones. Use expand/contract to stage renames and type changes that can't be made compatible in one step. Enforce the rules before shipping with a schema registry or a CI check such as <code>buf breaking</code>.</p>`,
      followups: [
        "During a rolling deploy, which version pairs need backward compatibility and which need forward compatibility?",
        "How does a rollback change what you need?",
        "Which changes need more than one step to stay compatible? How would you roll them out?",
      ],
      pitfalls: [
        "Saying only backward compatibility matters",
        "Thinking a database migration makes old data disappear instantly",
        "Assuming 'just add a field' is always safe, even with strict decoders or whole-record rewrites",
      ],
    },
    {
      id: "q04",
      q: "What's the difference between backward and forward compatibility?",
      diff: "easy",
      section: "why-encoding",
      a: `<p><strong>Backward compatibility: newer code can read data written by older code.</strong> Say v2 adds an optional <code>photo_url</code>. When v2 reads a v1 record, it finds no value and uses the default.</p>
<p><strong>Forward compatibility: older code can read data written by newer code.</strong> Say v1 gets a v2 Protobuf record with a tag it has never seen, tag 4. It uses the wire type to skip those bytes, keeps them as an unknown field, and carries on.</p>
<p>To remember the difference, think <em>backward</em> when new code looks back at old data and <em>forward</em> when old code handles data from the future. Of the four possible code and data pairs, only the pairs with different versions need these rules. Old code with old data and new code with new data are straightforward.</p>
<ul>
<li><strong>Forward is the harder one.</strong> The author of new code knows the old format and can handle it explicitly. Old code can't know what will change. It needs general rules: skip unfamiliar tags, ignore unknown JSON properties, and map unfamiliar enum values to "unknown". Jackson fails on unknown properties by default.</li>
<li><strong>Reading isn't the whole story.</strong> Old code may decode a record into its own model and write the whole thing back. It must <strong>preserve</strong> unknown fields to avoid silently losing data.</li>
<li>Rolling deploys need both directions. Rollbacks need forward compatibility because old code sees new data. Reading archives needs backward compatibility. For APIs where servers deploy first, requests must be backward compatible and responses must be forward compatible.</li>
</ul>`,
      followups: [
        "Which direction does a rollback need?",
        "What's an example of a change that's backward compatible but not forward compatible?",
        "Why isn't ignoring unknown fields enough when old code also writes records?",
      ],
      pitfalls: [
        "Swapping the definitions",
        "Thinking that ignoring unknown fields is enough when old code rewrites whole records",
      ],
    },

    // --- language-specific-formats ---
    {
      id: "q-pickle-security",
      q: "Why shouldn't services exchange data using Java serialization or Python pickle?",
      diff: "easy",
      section: "language-specific-formats",
      a: `<p>Java serialization and Python pickle fail on four counts, and the last one is a security hole. They tie services to one language and make upgrades brittle. Java's built-in format is also bulky and slow. Worst of all, decoding can run an attacker's code.</p>
<ul>
<li><strong>Language lock-in</strong>: the bytes encode one language's classes, often tied to a library version. A Go or JavaScript service can't read them, and neither can another company. Keep that data long enough and you're stuck with the language.</li>
<li><strong>Brittle versioning</strong>: change <code>serialVersionUID</code> and the decoder throws <code>InvalidClassException</code>. Renaming or moving a class can make stored data unreadable. There's no reliable way to keep reads compatible in either direction.</li>
<li><strong>Efficiency</strong>: Java's built-in format embeds class descriptors and is bulky and slow.</li>
<li><strong>Remote code execution</strong>: to rebuild an object, the decoder creates instances of whatever classes the bytes name and runs their hooks. Java examples include <code>readObject</code> and <code>hashCode</code> when rebuilding a HashMap. In pickle, there's <code>__reduce__</code>. An attacker who controls the bytes can make commands run by chaining hooks in ordinary libraries on the classpath. These are called "gadget chains". Frohoff and Lawrence demonstrated the issue in 2015 with ysoserial. The Apache Commons Collections chain later yielded published exploits against Jenkins, WebLogic, WebSphere and JBoss. A type check <em>after</em> decoding is too late. The damage happens during decoding.</li>
</ul>
<p>Use a data-only format that works across languages: Protobuf, Avro or JSON with a schema. If you're stuck with a legacy system, never deserialize untrusted input. Use allow-list filters, which came with JEP 290 in JDK 9 and were backported to 8u121. JEP 415 added context-specific filters in JDK 17. Plan a migration too. "Internal only" isn't a defense because other bugs can expose caches, queues and admin ports.</p>
<p>The same issue hit machine learning. Pickle-based model checkpoints can run code when you load them. That's why Hugging Face created safetensors and PyTorch 2.6 made <code>torch.load</code> default to <code>weights_only=True</code>.</p>`,
      followups: [
        "Is it acceptable for a cache that only your own service reads and writes?",
        "How would you migrate a database that stores pickled blobs without downtime?",
      ],
      pitfalls: [
        "Validating the object after deserialization, when the exploit has already run",
        "Thinking TLS or encryption fixes the problem",
        "Only mentioning performance",
      ],
    },

    // --- textual-formats ---
    {
      id: "q03",
      q: "What are the downsides of using JSON for large-scale data exchange?",
      diff: "easy",
      section: "textual-formats",
      a: `<p>JSON isn't wrong at scale, but it costs you in four ways that add up when you move billions of records.</p>
<ul>
<li><strong>Size</strong>: without a schema, every record repeats every field name and writes out numbers in decimal. The book's example takes 81 bytes in JSON and 32–34 bytes in Avro, Protobuf or Thrift Compact. That's about 2.4x before compression. The ratio varies: records with many short values and long field names save the most in binary. Gzip narrows the gap but uses CPU time.</li>
<li><strong>Parsing cost</strong>: turning text into numbers and strings is slower than reading binary fields whose lengths come first.</li>
<li><strong>Weak types</strong>: JSON doesn't distinguish integers from floats. Many parsers, including JavaScript's, read numbers as doubles, so integers above 2^53 can change without warning. There's no binary type, so bytes need Base64, which adds 33%. There's no standard for dates or decimals.</li>
<li><strong>No enforced schema</strong>: JSON Schema is optional. Each consumer's parsing code sets the real rules, and nothing checks compatibility before you ship a change.</li>
</ul>
<p>JSON still makes sense when readability and universal tooling matter more than efficiency. Think public APIs, browsers, config files, and data shared at low volume or across organizations. For high-volume internal pipelines, use Protobuf or Avro with a schema registry. Use Parquet for analytic files.</p>`,
      followups: [
        "Would gzip make JSON good enough?",
        "When would you still choose JSON for internal traffic?",
      ],
      pitfalls: [
        "Quoting a universal size ratio",
        "Saying the JSON spec limits integers to 53 bits (the parsers do)",
      ],
    },
    {
      id: "q-big-ids-json",
      q: "Your API returns 64-bit order IDs as JSON numbers. The web client says 'order not found' for some orders. Why does it happen only for some IDs, and how do you fix it without breaking clients?",
      diff: "medium",
      section: "textual-formats",
      a: `<p><strong>JavaScript can change the ID</strong> before the client uses it. <code>JSON.parse</code> reads every number as an IEEE-754 double, which has a 53-bit significand. Integers up to 2^53 (9,007,199,254,740,992) are exact. Above that, doubles can't represent every integer, so <code>9007199254740993</code> quietly becomes <code>9007199254740992</code>. Even an ID that a double can represent exactly can come back different. JavaScript prints the shortest decimal that maps to that double: 1050118621198921728 prints as 1050118621198921700. The client builds <code>/orders/&lt;rounded id&gt;</code> and asks for a different order without ever seeing a parsing error.</p>
<p>Only IDs above 2^53 break. Small sequential IDs in a development database never hit the limit. Most Snowflake-style production IDs do because they put a timestamp in the high bits. The JSON spec, RFC 8259, leaves precision up to implementations. The Go or Java server is fine, and the client's parser is the culprit.</p>
<p><strong>Use expand/contract:</strong> give clients a string before taking the number away.</p>
<ol>
<li>Add a string copy alongside the number (<code>"id": 1050118621198921728, "id_str": "1050118621198921728"</code>), as Twitter's API did.</li>
<li>Move clients to the string field. Treat IDs as opaque strings and never parse them as numbers.</li>
<li>Track which clients still read the numeric field and deprecate it. You can also drop it in a new API version once telemetry shows the old clients are gone.</li>
</ol>
<p>For new APIs, return IDs as strings from day one, as Discord does. If a client needs arithmetic, use a BigInt-aware parser. <code>JSON.parse</code> never produces BigInt. Check other consumers too: logs, analytics pipelines and spreadsheets round the same way.</p>`,
      followups: [
        "Why didn't this show up in testing?",
        "Would switching the server to float64 or decimal help?",
        "How do you roll the change out to mobile apps that update slowly?",
      ],
      pitfalls: [
        "Blaming the database or caching",
        "Changing the field's type in place (breaks every existing client)",
        "Blaming the JSON spec for the 53-bit limit instead of the parsers",
      ],
    },

    // --- thrift-protobuf ---
    {
      id: "q-protobuf-encoding",
      q: "How does Protocol Buffers encode a record, and why is it so much smaller than JSON?",
      diff: "medium",
      section: "thrift-protobuf",
      a: `<p>Protobuf saves space by writing a numeric <strong>key</strong> and a value for each field. The key is a varint, an integer whose byte count can vary. It holds <code>(field_number &lt;&lt; 3) | wire_type</code>. The schema maps those numbers back to names, so the names never need to appear in the bytes.</p>
<ul>
<li><strong>Wire types</strong> tell readers where a value ends, even for an unfamiliar field. VARINT (0) uses a variable number of bytes. I64 uses code 1 and takes 8 bytes. I32 uses code 5 and takes 4 bytes. LEN (2) starts with a varint length, followed by that many bytes. It covers strings, bytes, nested messages and packed repeated numbers.</li>
<li><strong>Varints</strong> use 7 bits per byte to hold the number, lowest bits first. The high bit is set when more bytes follow. For example, 1337 takes <code>b9 0a</code>.</li>
<li><strong>Repeated fields</strong>: for strings and messages, each element gets its own copy of the key. For numbers, proto3 packs the elements into one LEN run by default.</li>
<li><strong>Negative numbers</strong>: plain <code>int64</code> takes 10 bytes for −1. The zigzag encoding for <code>sint64</code> gets it into 1 byte.</li>
</ul>
<p>In the book's example, <code>0a 06 "Martin"</code> is field 1, LEN, with length 6. The bytes <code>10 b9 0a</code> are field 2, VARINT, with value 1337. Then <code>1a 0b "daydreaming" 1a 07 "hacking"</code> writes field 3 twice. That's 33 bytes against 81 for JSON. Thrift's CompactProtocol takes 34 bytes and BinaryProtocol takes 59. Avro drops the keys too and takes 32.</p>
<p>Neither <code>required</code> nor <code>optional</code> changes the bytes, and unset fields take no space. Give numbers 1–15 to fields you use often because their keys take just one byte. Without the schema, <code>protoc --decode_raw</code> can show tags and values, but not names or meanings.</p>`,

      followups: [
        "How does an old reader skip a field it has never seen?",
        "When would you choose sint64 or fixed64 over int64?",
        "What can you learn from the bytes without the .proto file?",
      ],
      pitfalls: [
        "Saying field names are encoded (that's JSON and MessagePack)",
        "Thinking 'required' or 'optional' changes the bytes",
        "Using int64 for values that are often negative",
      ],
    },

    // --- field-tags-evolution ---
    {
      id: "q08",
      q: "What goes wrong if writers start writing a new required field before you upgrade readers?",
      diff: "hard",
      section: "field-tags-evolution",
      a: `<p>Separate the two directions first, because the danger isn't where most people look. Old readers usually cope with a new field, though they can lose it when they write records back. The failure people miss is that <strong>new readers can't read old records</strong>.</p>
<ul>
<li><strong>Old readers seeing the new field (forward)</strong>: Protobuf and Thrift use the wire type to skip a tag they don't recognize. Avro ignores a writer's field the reader doesn't have. An old reader that decodes into its own model and rewrites the whole record can drop the new field. It has to preserve unknown fields to avoid that. Strict JSON decoders are another risk: Jackson throws on unknown properties by default.</li>
<li><strong>New readers seeing old data (backward)</strong>: this is what a <em>required</em> field breaks. Every old record lacks it. In proto2, parsing fails with a missing-required-field error. In Avro, a reader field without a default fails schema resolution. The writers you just deployed are usually readers too. They start rejecting existing rows, queued messages and requests from old clients. A schema registry in BACKWARD mode would have refused the schema at registration.</li>
<li><strong>It's also permanent</strong>. Remove the field or make it optional, and any old reader that still requires it breaks. That's why people say "required is forever" and why proto3 dropped <code>required</code>. In Avro, removing a default later breaks reads of any data that still lacks the field.</li>
</ul>
<p><strong>Use expand/contract</strong> to stage the rollout:</p>
<ol>
<li>Add the field as optional with a sensible default. In proto3, use <code>optional</code> or a wrapper if "absent" must differ from zero.</li>
<li>Deploy readers that tolerate its absence and preserve it when they rewrite records.</li>
<li>Deploy writers that set it.</li>
<li>Backfill old data in throttled batches, if historical records need it.</li>
<li>Require the field in application validation rather than the wire schema. Reject requests without it at the API layer.</li>
</ol>
<p>Never add or remove a required field. Never reuse a tag, and roll out readers before writers.</p>`,
      followups: [
        "What if the field must always be present for business reasons?",
        "How would a schema registry or a CI check have caught this?",
      ],
      pitfalls: [
        "Making the field required in the wire schema",
        "Upgrading writers before readers can preserve the field",
        "Claiming old binary-format readers crash on the unknown field (they skip it)",
      ],
    },
    {
      id: "q-tag-reuse",
      q: "In Protobuf, why must you never reuse a field number, and how do you prevent it?",
      diff: "medium",
      section: "field-tags-evolution",
      a: `<p>Never reuse a deleted field number, because <strong>Protobuf uses the number to identify the field</strong>. The bytes contain only the number, wire type and value. They never contain the name. Old data and old code outlive the deletion. The old number can still sit in database rows, logs, queues, caches and backups. Old code can still run on servers you haven't upgraded and in mobile apps that never will upgrade.</p>
<ul>
<li><strong>Same wire type</strong>: there's no error at all. Say someone deletes <code>int64 favorite_number = 2</code> and adds <code>int64 referrer_id = 2</code>. New code reads old records and gets referrer_id = 1337. Old code reads new records and gets favorite_number = 4242. Both reads silently corrupt the meaning.</li>
<li><strong>Different wire type</strong>: the parser typically can't use the value and files it under unknown fields. The field quietly reads as unset.</li>
<li><strong>Renumbering</strong> a field has the same problem. To the parser, you've deleted one field and added another, so the two versions skip each other's value.</li>
</ul>
<p><strong>How to prevent reuse</strong>:</p>
<ul>
<li>When deleting, add <code>reserved 2;</code> and <code>reserved "favorite_number";</code>. Reuse then causes a compile error.</li>
<li>Check for breaking changes in CI. Run <code>buf breaking</code> against the main branch.</li>
<li>Require the schema's owners to review <code>.proto</code> changes. Mark fields <code>[deprecated = true]</code> before deleting them.</li>
<li>Apply the same rule to enum numbers.</li>
</ul>
<p>An operational analogy: at Knight Capital in 2012, a repurposed flag meant something different to the one server still running old code. The firm lost more than $440 million in about 45 minutes.</p>`,
      followups: [
        "Which type changes are safe in place, and which aren't?",
        "What does proto3 do with unknown fields, and why does it matter for proxies?",
        "Why did proto3 remove required fields?",
      ],
      pitfalls: [
        "'We deleted all the old data, so it's fine' (caches, queues, backups, old clients)",
        "Thinking it's safe to renumber a field because renaming it doesn't change the bytes",
        "Assuming the parser will throw an error",
      ],
    },
    {
      id: "q-enum-value-added",
      q: "Is adding a new value to an enum a breaking change?",
      diff: "medium",
      section: "field-tags-evolution",
      a: `<p>It depends on the readers, and that's the point. On the wire it looks like a safe addition, but old code has never seen the value and has to do something with it. New code reading old data is always fine. The question is <strong>old code reading new data</strong>.</p>
<ul>
<li><strong>Protobuf proto2</strong> uses closed enums. In C++ and Java, the decoder moves an unfamiliar number into the unknown fields and returns the field's default. A TEAM plan can show up as FREE without an error.</li>
<li><strong>Protobuf proto3</strong> uses open enums. The decoder keeps the raw number, and Java exposes it as <code>UNRECOGNIZED</code>. Your switch statement still has to handle it.</li>
<li><strong>Avro</strong> raises a schema resolution error if a writer uses a symbol the reader's enum doesn't have. The exception is when the reader's enum declares a default symbol (Avro 1.9+).</li>
<li><strong>JSON APIs</strong>: strict decoders such as Swift Codable enums and Jackson's default enum handling throw an error. Even lenient code can fall into an else branch and show a "pending" payment as failed.</li>
</ul>
<p><strong>How to roll out new values safely</strong>:</p>
<ul>
<li>Make value 0 an <code>UNSPECIFIED</code> sentinel. Proto3 requires the first value to be 0 and uses it as the default.</li>
<li>Don't reuse or renumber enum values. Reserve any values you remove.</li>
<li>In every reader, map unfamiliar values to an explicit "unknown" case. Never let the default branch mean "failed".</li>
<li>Upgrade readers before writers start sending the new value.</li>
<li>For public APIs, say from the start that enums can grow, or introduce new values behind a version.</li>
</ul>`,
      followups: [
        "How would you roll out a new order status across ten services that all switch on it?",
        "What does an old proto2 reader do if it rewrites a record holding the new value?",
      ],
      pitfalls: [
        "'It's additive, so it's safe'",
        "Using the default case of a switch to mean 'everything else is failed'",
        "Renumbering enum values to keep them sorted",
      ],
    },

    // --- avro ---
    {
      id: "q02",
      q: "How do Protobuf, Thrift, and Avro differ? When would you pick each?",
      diff: "hard",
      section: "avro",
      a: `<p>All three use schemas for binary encoding and support code generation. Protobuf and Thrift label fields with numbers. Avro writes values in schema order without any field labels. That difference drives everything else.</p>
<ul>
<li><strong>Protocol Buffers</strong> (Google, 2008) writes each field as a varint key and a value. The key packs the field number and wire type. The book's example takes 33 bytes. You assign tags by hand: add optional fields with new tags and never reuse a number. Readers skip and preserve unknown fields. Proto3 dropped <code>required</code>. Protobuf is the default encoding for gRPC.</li>
<li><strong>Thrift</strong> (Facebook, 2007) also uses tags but has several encodings. BinaryProtocol takes 59 bytes: a type byte, a 2-byte tag, and fixed-width integers and lengths. CompactProtocol takes 34 bytes. It fits the tag delta (the difference from the previous field's tag number) and the type into one byte. It also uses zigzag varints. Thrift has a true list type that can nest and its own RPC stack, often over raw TCP.</li>
<li><strong>Avro</strong> (Hadoop, 2009) writes only values, in the order set by the writer's schema. With no tags or types per record, it's the most compact of the three, at 32 bytes for the book's example. Avro stores the schema once per file or refers to it by ID. The reader needs the <strong>exact writer's schema</strong> and matches its fields to the reader's schema by name.</li>
</ul>
<p><strong>How schemas change</strong>:</p>
<ul>
<li>Protobuf/Thrift: add and remove optional fields only, and give each addition a fresh tag. Avro: add or remove only fields that have defaults.</li>
<li>A rename in Protobuf or Thrift leaves the bytes alone but breaks the JSON mapping and code. Avro uses aliases in the reader's schema. Those only let new readers handle old data.</li>
<li>Code generation is central to Protobuf and Thrift but optional in Avro. That makes Avro a good fit for schemas generated on the fly and dynamically typed languages.</li>
<li>Protobuf and Thrift decode a record with the schema compiled into the reader. Avro needs the schema that wrote it. Find it using the container file header, the version prefix or the registry ID.</li>
</ul>
<p>Pick Protobuf for service contracts with gRPC and for mobile clients. Thrift makes sense mostly if you already use it: Meta maintains fbthrift. Avro suits Hadoop, data-lake files, and Kafka with a schema registry. It also fits schemas generated from databases for dumps or change data capture.</p>`,
      followups: [
        "Where does the Avro reader get the writer's schema?",
        "Why are tag numbers a problem for schemas generated from a database?",
        "Why does the 1-byte difference between Protobuf and Avro not matter, and what does?",
      ],
      pitfalls: [
        "Calling Avro schemaless",
        "Treating the size gap between the binary formats as the deciding factor (dropping names from JSON is the big win)",
      ],
    },
    {
      id: "q05",
      q: "How does Avro handle schema evolution if there are no field tags?",
      diff: "hard",
      section: "avro",
      a: `<p>Avro uses <strong>two schemas</strong>. First it decodes the bytes with the <strong>writer's schema</strong>, the exact schema used to write them. That gives the values in the writer's order: lengths, zigzag varints and union branch indexes. Then it matches fields by name to the <strong>reader's schema</strong>, the shape the application expects:</p>
<ul>
<li>The writer and reader can list fields in different orders. Avro matches them by name.</li>
<li>Avro ignores any field the writer has but the reader doesn't.</li>
<li>If only the reader has a field, Avro uses the <strong>reader's default</strong>. Without a default, decoding fails.</li>
<li>Add or remove only fields with defaults. Adding one without a default breaks backward compatibility. Removing one without a default breaks forward compatibility.</li>
<li><strong>Renames</strong> use aliases in the reader's schema. That's backward-compatible only: old readers can't find their field in data written under the new name.</li>
<li>To allow null, include it as a choice in a union. A union's default has to match its first branch, so list null first for a null default. Avro 1.12 relaxed the rule to the first matching branch. Adding a union branch is backward-compatible only.</li>
<li>Avro only allows <strong>type promotions</strong>. An int can become a long, float or double. A long can become a float or double, and a float can become a double. Avro also allows string and bytes in either direction.</li>
</ul>
<p><strong>Where to find the writer's schema</strong>:</p>
<ul>
<li>Object container files store it once in the file header.</li>
<li>Databases such as LinkedIn's Espresso put a schema version number before each individually written record.</li>
<li>Avro RPC negotiates the schema when it sets up the network connection.</li>
<li>In Kafka, look for a 5-byte prefix: magic byte 0 followed by a 4-byte schema registry ID.</li>
</ul>
<p>The overhead per record stays small. If you generate schemas from database tables, you can regenerate them when columns change because Avro matches by name.</p>`,
      followups: [
        "What happens if a reader field has no default?",
        "What happens if you decode with the wrong writer's schema?",
      ],
      pitfalls: [
        "Saying aliases make renames compatible in both directions",
        "Forgetting that the reader needs the exact writer's schema",
      ],
    },
    {
      id: "q-avro-vs-protobuf-evolution",
      q: "Compare how Protobuf and Avro handle adding, removing and renaming fields. When would you choose Avro?",
      diff: "hard",
      section: "avro",
      a: `<p>Protobuf puts <strong>tag numbers</strong> in the bytes to identify fields. Avro writes no field identifiers. It decodes with the schema that wrote the data, then matches fields by name to the reader's schema.</p>
<ul>
<li><strong>Add</strong>. In Protobuf, make the field optional and give it a fresh tag. Old code skips it but keeps it, and new code uses the default if it's missing. In Avro, give the field a default. Otherwise new readers can't read old data, so the change breaks backward compatibility.</li>
<li><strong>Remove</strong>. In Protobuf, remove only optional fields and reserve their tags and names. In Avro, remove only fields with defaults. Otherwise old readers fail when the field is missing from new data. That breaks forward compatibility.</li>
<li><strong>Rename</strong>. In Protobuf, the bytes stay the same, but the rename breaks the JSON mapping, text format and code. In Avro, use an alias in the reader's schema. That only works backward, when new readers read old data.</li>
<li>Adding a union branch in Avro is backward-compatible only. For a null default, list null first in the union. Avro allows only type promotions (int → long → float → double, string ↔ bytes). In Protobuf, new code can read a change from int32 to int64, but old code truncates the value.</li>
<li>At read time, Avro needs the exact writer's schema. Find it via the container file header, version prefix or registry ID. Protobuf can decode with whatever compatible schema the reader has.</li>
</ul>
<p><strong>Choose Avro</strong> if the schema is generated for you, as with database dumps or change data capture (CDC). When columns change, regenerate the schema. Nobody has to assign tags. Avro also fits Hadoop and data-lake files because its container files carry their schema. It works for Kafka with a schema registry too. <strong>Choose Protobuf</strong> for hand-written RPC contracts with code generation, for mobile clients, or when you must decode a record without a schema service.</p>`,
      followups: [
        "Where does an Avro consumer in Kafka get the writer's schema?",
        "What does BACKWARD_TRANSITIVE add over BACKWARD?",
        "Why is Avro's encoding smaller than Protobuf's?",
      ],
      pitfalls: [
        "Calling Avro 'schemaless'",
        "Saying aliases make renames compatible in both directions",
        "Forgetting that Avro needs the writer's schema at read time",
      ],
    },

    // --- merits-of-schemas ---
    {
      id: "q-choose-format",
      q: "How would you choose an encoding format for a new system? What would you pick in a few common cases, and why?",
      diff: "medium",
      section: "merits-of-schemas",
      a: `<p>Choose based on who writes and reads the data, what languages they use, and how long they need the data. Here are six things to check:</p>
<ul>
<li><strong>Evolution</strong>: can old and new code read each other's data, and can a tool check the rules? Protobuf and Thrift can do it with optional fields and fresh tags. Avro can do it with fields that have defaults. Built-in language serialization doesn't provide those rules.</li>
<li><strong>Who reads it</strong>: choose JSON for browsers, partners and clients you don't know. Services you own can share a <code>.proto</code> file or use the same schema registry.</li>
<li><strong>Size and speed</strong> matter most at high volume. The book's record takes 81 bytes as JSON and 32 to 34 in Avro, Protobuf and Thrift's CompactProtocol. The difference matters less at low volume or after compression.</li>
<li><strong>Readability</strong>: you can fetch JSON with curl and read it in a text editor. Binary formats need tools and the schema.</li>
<li><strong>Type fidelity</strong>: 64-bit integers, decimals, binary data and timestamps are weak spots in JSON.</li>
<li><strong>Safety</strong>: never decode untrusted input with a format that can instantiate arbitrary classes.</li>
</ul>
<p><strong>Typical picks</strong>:</p>
<ul>
<li>For public APIs and browsers, use JSON over HTTP and describe it with OpenAPI. Send IDs as strings and publish rules for what clients must tolerate.</li>
<li>For internal service calls, use Protobuf with gRPC for typed contracts, generated code and deadlines. Check for breaking changes in CI with a tool such as <code>buf breaking</code>.</li>
<li>For streams shared by many teams, use Avro or Protobuf with a schema registry. Choose a transitive mode, which checks compatibility against older versions too.</li>
<li>For database dumps, change data capture and other machine-generated schemas, use Avro. Nobody has to assign or guard tags.</li>
<li>For analytics files, choose Parquet to store by column or Avro container files to store by row.</li>
<li>Even for caches and queues between your own services, use a format that works across languages. Never use pickle or Java serialization there.</li>
</ul>
<p>It's normal to mix formats: JSON at the edge, Protobuf inside, and Avro or Parquet in the data lake. Clear compatibility rules and an automated check matter more than which format you pick.</p>`,
      followups: [
        "Why not use JSON everywhere and gzip it?",
        "When is Avro a better fit than Protobuf?",
        "What would make you consider a zero-copy format such as FlatBuffers or Cap'n Proto?",
      ],
      pitfalls: [
        "Choosing on payload size alone",
        "Using a language-specific format for anything that is stored or shared",
        "Leaving out how the schema will change and how you'll check compatibility",
      ],
    },
    {
      id: "q-kafka-schema-governance",
      q: "Design schema evolution for a Kafka platform shared by 50 producer and consumer teams.",
      diff: "hard",
      section: "merits-of-schemas",
      a: `<p><strong>1. Require a schema registry.</strong> Use one subject per topic. Confluent names it <code>&lt;topic&gt;-value</code> by default. If a topic carries several event types, use record names as subjects. Each message carries a 5-byte prefix: magic byte 0 followed by a 4-byte schema ID. Consumers fetch each schema once and cache it. Pick Avro or Protobuf for small messages and clear rules for schema changes. Use JSON Schema if teams need payloads they can read as text.</p>
<p><strong>2. Choose compatibility modes deliberately.</strong> Each mode implies a deploy order: BACKWARD means consumers upgrade first, FORWARD means producers go first, and FULL allows either order. With 50 teams, you can't coordinate that order, and consumers replay retained history, so default to FULL_TRANSITIVE. Use BACKWARD_TRANSITIVE where consumers reliably upgrade first. Non-transitive checks only compare with the latest version. That's not enough when you keep months of data.</p>
<p><strong>3. Check every change in CI.</strong> Run the registry's compatibility check or <code>buf breaking</code> for Protobuf. Don't wait until a producer sends a message. Set <code>auto.register.schemas=false</code> in producers so only CI registers schemas.</p>
<p><strong>4. Give breaking changes a new topic or event type.</strong> For a migration window, publish both the old and new forms. Use lag dashboards as you move consumers over, then retire the old topic. Never edit a schema in place to "fix" it.</p>
<p><strong>5. Handle failures at runtime.</strong> Stream processors that consume and republish must preserve unknown fields. Send poison messages to a dead-letter topic instead of blocking a partition.</p>
<p><strong>6. Assign owners and spell out meanings.</strong> Give every schema an owning team and reviewers. Document units and meanings in the schema itself: <code>amount_cents</code>, not <code>amount</code>. Types don't catch mistakes about meaning. Think of the Mars Climate Orbiter's unit mix-up.</p>`,
      followups: [
        "A team must make a breaking change. Walk through the migration.",
        "A consumer reprocesses from offset 0 after a bug fix. What can go wrong?",
        "How do you stop a producer from bypassing the registry?",
      ],
      pitfalls: [
        "Choosing NONE 'for flexibility'",
        "Using non-transitive checks while retaining months of data",
        "Ignoring deploy order",
      ],
    },

    // --- dataflow-databases ---
    {
      id: "q-rolling-upgrade-field-loss",
      q: "During a rolling deploy, a field that the new version writes keeps disappearing from some records. Diagnose and fix it.",
      diff: "medium",
      section: "dataflow-databases",
      a: `<p>Old instances are probably dropping the field when they rewrite the <strong>whole object</strong>. They read records from the new version into a model that has no slot for the field. Think of an ORM entity, a DTO or a typed JSON mapping. The old code changes something else and writes the object back, and the new field disappears with no error and no log line. The read may be forward compatible, but ignoring a field doesn't mean keeping it.</p>
<p>First ask what the write path does. Does it replace a whole document or a JSON or Protobuf blob in a key-value store or cache? Does the API use GET, then modify and PUT the whole record? That's where this happens. A relational UPDATE that names only the columns v1 knows leaves the columns v1 doesn't know alone.</p>
<p>To confirm it, match missing values to writes from old instances. Use version tags in request logs or on the records themselves.</p>
<p><strong>How to fix it</strong>:</p>
<ul>
<li><strong>Preserve unknown fields end to end</strong>. Protobuf does this by default, including proto3 since 3.5. Configure JSON mappers to keep any extra properties and write them back.</li>
<li><strong>Write only what changed</strong>. Use a column-level UPDATE, a JSON merge patch or field masks.</li>
<li><strong>Stage the rollout (expand/contract)</strong>. First ship a version that can tolerate and keep the field everywhere. Only then ship a version that writes it.</li>
<li><strong>Remember rollbacks</strong>. A rollback puts old code back in contact with new data. Roll back to the version that preserves the field.</li>
</ul>`,
      followups: [
        "How would you catch this in testing before production?",
        "What changes if the 'old version' is a mobile app that syncs objects back to your API?",
        "How does this interact with optimistic concurrency control?",
      ],
      pitfalls: [
        "Blaming replication lag or caching",
        "Assuming a forward-compatible format can't lose data. Ignoring a field doesn't keep it.",
        "Proposing a big-bang migration",
      ],
    },
    {
      id: "q-zero-downtime-rename",
      q: "How do you rename a database column or a field in stored documents without downtime? Servers upgrade in batches, and you may have to roll back.",
      diff: "medium",
      section: "dataflow-databases",
      a: `<p>Use <strong>expand/contract</strong>, also called parallel change. Make one compatible change per deploy. If you run <code>ALTER TABLE ... RENAME COLUMN</code> in the same deploy as the code change, you immediately break every server still on the old version, and any rollback target.</p>
<ol>
<li><strong>Expand</strong>: add a new column that allows null, or a new optional field with a default.</li>
<li><strong>Dual write</strong>: deploy code that writes both columns. Read the new one and fall back to the old one when needed.</li>
<li><strong>Backfill</strong> old rows in small, throttled batches. One giant transaction can cause locks and replication lag.</li>
<li><strong>Switch reads</strong> to the new column only.</li>
<li><strong>Stop writing the old column</strong> only when no running version or rollback target still reads it.</li>
<li><strong>Contract</strong>: drop the old column, ideally after the rollback window has closed.</li>
</ol>
<p>Each deploy must be compatible with the one before and after it, because rolling deploys and rollbacks run adjacent versions side by side.</p>
<p>In PostgreSQL 11+, adding a column with a non-volatile default only changes metadata. MySQL 8.0.12+ can also add a column with a metadata-only change using <code>ALGORITHM=INSTANT</code>. If a change rewrites a large table, use an online schema-change tool such as gh-ost. Stripe's "Online migrations at scale" post shows how to use the same dual-write pattern to move data between models.</p>
<p><strong>For encoded records</strong>, an Avro rename using reader aliases only works backward. Use expand/contract there too. A Protobuf rename doesn't change the bytes, but it breaks the JSON mapping and any code that uses the name.</p>`,
      followups: [
        "How many deploys does this take, and why can't you merge steps 2 and 5?",
        "How do you know the backfill is complete and stays complete?",
        "What changes if mobile clients read this field through your API?",
      ],
      pitfalls: [
        "Running ALTER TABLE ... RENAME COLUMN in the same deploy as the code change",
        "Dropping the old column before the rollback window has closed",
        "Backfilling in one giant transaction (locks, replication lag)",
      ],
    },

    // --- dataflow-services ---
    {
      id: "q06",
      q: "Contrast REST and RPC. When would you pick each?",
      diff: "medium",
      section: "dataflow-services",
      a: `<p><strong>REST</strong> fits public and browser APIs. RPC fits typed calls between services you control. REST is a style, not a protocol (Fielding, 2000). URLs identify resources, and HTTP supplies methods, status codes, caching, authentication and content negotiation. The data is usually JSON, often described with OpenAPI. Every language supports it, and you can debug it with curl or a browser. Caches, proxies, gateways and monitoring tools are widely available. It keeps the network visible, but text payloads can be verbose, schemas are optional, and fine-grained work can take many calls.</p>
<p><strong>SOAP</strong> is a third approach: an XML-based protocol with WSDL and the WS-* standards. It relies heavily on code generation. Vendors had trouble getting their implementations to work together, and it survives mostly in large enterprises.</p>
<p><strong>RPC frameworks</strong> give you typed contracts, generated stubs and compact binary encoding. gRPC uses Protobuf over HTTP/2, with unary and streaming calls and deadlines. Other examples are Thrift, often over raw TCP, Finagle and Rest.li. Inspecting traffic takes tools, and browsers need gRPC-Web. The biggest trap is treating a remote call like a local function.</p>
<p>A remote call might be lost or time out without telling you what happened. If you retry, it might run twice. Latency varies, every argument has to be encoded, and the call may cross languages. Good frameworks make those limits visible with futures, deadlines and idempotency keys. See <a href="#/ch8/learn/unreliable-networks">ch8</a> for more.</p>
<p>Either way, servers deploy first, so requests must be backward compatible and responses forward compatible. gRPC follows Protobuf's tag rules. JSON depends on clients ignoring unknown fields and enum values, but strict decoders won't. The <a href="#/viz/ch4/api-evolution">api-evolution visualization</a> shows a new response field breaking a Jackson-based client. It also shows how versioning protects clients from renames.</p>
<p>Choose REST/JSON when reach and tooling matter most, as with public APIs and browser-facing endpoints. Use gRPC when you control both services and need efficiency, streaming or strict contracts. Many companies use both: gRPC inside and a REST or GraphQL gateway at the edge.</p>`,
      followups: [
        "How do you make retries safe?",
        "How do you version a public REST API?",
      ],
      pitfalls: [
        "Calling REST a protocol",
        "Assuming gRPC removes network failure modes",
      ],
    },
    {
      id: "q-remote-vs-local",
      q: "Why can't you treat a remote call like a local function call? How do modern RPC frameworks help?",
      diff: "medium",
      section: "dataflow-services",
      a: `<p>Because a network call differs from a local call in ways the caller can't ignore. A framework can make the call look local, but your code still has to handle the network:</p>
<ul>
<li>The network can lose the request or the response. The remote machine can be slow or down, and the caller can't control it.</li>
<li><strong>A timeout doesn't tell you what happened.</strong> The action may have run, partly run, or not run at all.</li>
<li>If only the response was lost, a retry can run the action twice. To make retries safe, use an idempotent action whose effect doesn't change on a repeat, or have the protocol catch duplicates.</li>
<li><strong>Latency</strong> is orders of magnitude higher and wildly variable.</li>
<li>You have to encode arguments. You can't send a pointer to shared memory, and large objects cost more to send.</li>
<li>Types have to cross language boundaries. For example, a 64-bit integer becomes a double in JavaScript and can lose precision.</li>
</ul>
<p>Waldo et al. at Sun made this argument in "A Note on Distributed Computing" (1994). CORBA, DCOM, Java RMI and EJB taught the lesson the hard way. Part of REST's appeal is that it keeps the network visible.</p>
<p><strong>Modern frameworks make the network explicit</strong>:</p>
<ul>
<li>Finagle and Rest.li use futures and promises so you can wait for a result or handle failure later. They also let you combine calls that run in parallel.</li>
<li>gRPC passes deadlines and cancellation down the call chain. A slow dependency can't keep every caller waiting.</li>
<li>Frameworks support streaming, service discovery and retries with backoff. Status codes can distinguish "failed" from "unknown".</li>
<li>Safe retries need idempotent operations or idempotency keys. With Stripe's <code>Idempotency-Key</code> header, a retry returns the first result.</li>
</ul>
<p>Try the failure modes in <a href="#/ch8/learn/unreliable-networks">ch8</a> and see how end-to-end deduplication works in <a href="#/ch12/learn/end-to-end-argument">ch12</a>.</p>`,
      followups: [
        "How would you make a 'charge card' RPC safe to retry?",
        "What is deadline propagation and why does it matter in a call chain?",
        "When would you still choose RPC over REST?",
      ],
      pitfalls: [
        "'Just retry on timeout'",
        "Claiming exactly-once delivery solves it without explaining deduplication",
        "Treating the timeout as proof the request failed",
      ],
    },
    {
      id: "q-public-api-versioning",
      q: "Design the versioning strategy for a public payments API used by thousands of merchants who rarely update their integrations.",
      diff: "hard",
      section: "dataflow-services",
      a: `<p><strong>1. Prefer additive changes that need no new version.</strong> Add optional request parameters, response fields or endpoints. These ship to every version, so they're safe only if clients cooperate. Strict decoders turn "additive" into "breaking": Jackson fails on unknown properties by default, and Swift Codable throws on unknown enum values. Publish the rules from day one: ignore unknown fields, expect enums to grow, and don't rely on field order.</p>
<p><strong>2. Put breaking changes behind a version.</strong> That includes required parameters, renames, type changes, removals and changes in meaning. Put the version in the URL (<code>/v1</code>) or a header, or use Stripe-style <strong>per-account pinned dates</strong>. Each account stays on the version current at its first request and can override it per request. That suits merchants who never touch their code.</p>
<p><strong>3. Translate versions at the edge of your API.</strong> The core uses only the newest contract. For clients pinned to an older version, small modules translate requests to the newest version and translate responses back. That keeps <code>if (version &lt; X)</code> branches out of the rest of the code. Think carefully about changes you can't translate back, such as a payment state old clients have no name for.</p>
<p><strong>4. Plan how to retire versions.</strong> Track usage by version and client. That's the only way to know who still reads a field. Publish changelogs, upgrade guides and deprecation timelines. Contact clients before retiring anything.</p>
<p><strong>5. Cover webhooks and events too.</strong> Version those payloads as well (Stripe does this per endpoint). Use idempotency keys to make retried POSTs safe, and never give an existing field a new meaning.</p>`,
      followups: [
        "How do you keep the codebase from filling up with version branches?",
        "How do webhooks complicate versioning?",
        "Is adding a new enum value a breaking change?",
        "A partner's integration broke when you added a response field. Whose bug is it, and what do you change?",
      ],
      pitfalls: [
        "Bumping the major version for every change",
        "Treating new enum values as automatically safe",
        "No plan for retiring old versions",
      ],
    },

    // --- dataflow-messages ---
    {
      id: "q07",
      q: "Why are message brokers useful compared to direct service calls?",
      diff: "medium",
      section: "dataflow-messages",
      a: `<p>A broker sits between sender and receiver and stores messages temporarily. It separates them <strong>in space</strong> because the sender doesn't need the receiver's address, and <strong>in time</strong> because the sender doesn't wait for the receiver to be ready. The sender usually hands off the message and moves on. Communication is asynchronous and usually one-way. If there's a reply, it comes back on a separate queue.</p>
<ul>
<li><strong>Buffering</strong>: if the consumer is down, restarting or overloaded, messages wait instead of failing the sender.</li>
<li><strong>Redelivery</strong>: if a consumer crashes, the broker delivers the message again instead of losing it.</li>
<li>The sender doesn't need the consumer's IP and port. That matters when VMs and containers come and go.</li>
<li><strong>Fan-out</strong>: one message can go to several consumers.</li>
<li>The producer publishes without knowing who reads the message. Consumers scale independently and read at their own rate.</li>
<li><strong>Replay</strong>: log-based brokers such as Kafka retain messages, so a new or fixed consumer can reprocess history.</li>
</ul>
<p><strong>What you give up</strong>: an immediate response and simple error handling. The sender can't tell whether the consumer processed the message, so failures surface later. For "exactly once" processing, you need deduplication or transactions (<a href="#/ch11/learn/messaging-systems">ch11</a>).</p>
<p>A broker carries bytes without interpreting them. Producers and consumers can deploy in any order if the encoding is backward and forward compatible. Consumers that republish must preserve unknown fields. If you keep a history, consumers must read every schema version still in the log. That's why registries offer transitive compatibility, which checks against older versions too.</p>`,
      followups: [
        "What do you lose compared to RPC?",
        "How do you evolve message schemas?",
      ],
      pitfalls: [
        "Claiming brokers guarantee exactly-once processing by default",
        "Forgetting that a broker doesn't remove the need for compatible encodings",
      ],
    },
    {
      id: "q-actor-model",
      q: "What is the actor model, and what changes when actors are distributed across machines?",
      diff: "medium",
      section: "dataflow-messages",
      a: `<p>The <strong>actor model</strong> is a way to run work concurrently. Instead of sharing memory between threads and protecting it with locks, put the logic in actors. Each actor has state nothing else can touch and a mailbox for incoming messages. It handles one message at a time, so it needs no locks. Actors talk only through asynchronous messages. A scheduler runs many actors on a few threads. Delivery isn't guaranteed, so write actors to cope with lost messages from the start.</p>
<p>In a <strong>distributed actor framework</strong>, you send to local and remote actors the same way. Examples include Akka and its fork Apache Pekko, Microsoft Orleans, and Erlang/OTP. For a remote actor, the framework encodes the message, sends it over the network and decodes it at the other end. That changes two things:</p>
<ul>
<li><strong>Location transparency works better than in RPC.</strong> RPC can make an unreliable network call look like a reliable local function. Actors already expect messages to get lost. Moving one to another node adds latency without breaking the code's assumptions. In effect, the framework builds a message broker into the programming model.</li>
<li><strong>Old and new actors need to read each other's messages.</strong> During a rolling upgrade, actors on new nodes send to actors on old ones. The encoding must be backward and forward compatible. That was the weak spot in the book's 2017 snapshot. Akka used Java serialization by default, so you could switch to Protobuf for compatibility. Orleans' format didn't support rolling upgrades: you deployed a new cluster and moved traffic over. Erlang record schemas were hard to change. Since then, Akka 2.6 (2019) disabled Java serialization by default. Orleans 7.0 (2022) introduced a serializer that can work across versions.</li>
</ul>
<p>Give messages an explicit schema you can change over time. Use Protobuf, or JSON with readers that tolerate changes. A lost message may be resent, so make handlers idempotent or detect duplicates. As with any API, distinguish safe additions from breaking changes.</p>`,
      followups: [
        "How is a distributed actor framework different from a log-based broker like Kafka?",
        "Why can a single actor do without locks?",
        "How would you change a message type exchanged between actors on different nodes during a rolling upgrade?",
      ],
      pitfalls: [
        "Assuming actor messages are delivered exactly once",
        "Thinking location transparency removes network latency or failures",
        "Keeping the framework's default language-specific serializer for a long-lived cluster",
      ],
    },
  ],
});
