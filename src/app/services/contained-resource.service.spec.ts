import fhir from 'fhir/r4';
import {ContainedResourceService, DuplicateContainedResourceIdError} from './contained-resource.service';

describe('ContainedResourceService', () => {
  let service: ContainedResourceService;

  beforeEach(() => {
    service = new ContainedResourceService();
  });

  it('imports an arbitrary resource without dropping unknown nested fields', () => {
    const prepared = service.prepareImportedResource(JSON.stringify({
      resourceType: 'Observation',
      id: 'observation-1',
      meta: {
        profile: ['http://hl7.org/fhir/4.0/StructureDefinition/Observation']
      },
      status: 'final',
      component: [{
        code: {text: 'Opaque component'},
        valueString: 'preserve me'
      }]
    }));

    expect((prepared.resource as any).component).toEqual([{
      code: {text: 'Opaque component'},
      valueString: 'preserve me'
    }]);
    expect(prepared.versionInfo).toEqual({
      version: 'R4',
      confidence: 'inferred',
      source: 'meta.profile'
    });
  });

  it('uses MIME fhirVersion as authoritative evidence', () => {
    const info = service.detectVersion(
      {resourceType: 'Patient'} as fhir.Resource,
      'application/fhir+json; fhirVersion=5.0'
    );

    expect(info).toEqual({version: 'R5', confidence: 'authoritative', source: 'content-type'});
  });

  it('imports a copied server resource with authoritative server-version provenance', () => {
    const serverResource = {
      resourceType: 'Practitioner',
      id: 'p2',
      meta: {lastUpdated: '2026-09-02T12:00:00Z'},
      active: true
    } as fhir.Practitioner;

    const prepared = service.prepareImportedResource(serverResource, [], '', 'R4');

    expect(prepared.resource).not.toBe(serverResource);
    expect(serverResource.meta.lastUpdated).toBe('2026-09-02T12:00:00Z');
    expect(prepared.resource.meta).toBeUndefined();
    expect(prepared.removedMetadata).toEqual(['meta.lastUpdated']);
    expect(prepared.versionInfo).toEqual({
      version: 'R4',
      confidence: 'authoritative',
      source: 'fhir-server'
    });
  });

  it('reports conflicting MIME and profile evidence as ambiguous', () => {
    const info = service.detectVersion({
      resourceType: 'Patient',
      meta: {profile: ['http://hl7.org/fhir/4.0/StructureDefinition/Patient']}
    } as fhir.Patient, 'application/fhir+json; fhirVersion=5.0');

    expect(info.version).toBeNull();
    expect(info.confidence).toBe('ambiguous');
    expect(info.details).toContain('R4');
    expect(info.details).toContain('R5');
  });

  it('falls back to the known Questionnaire version', () => {
    expect(service.detectVersion({resourceType: 'Patient'} as fhir.Resource, '', 'STU3'))
      .toEqual({version: 'STU3', confidence: 'inferred', source: 'questionnaire'});
  });

  it('generates an id and removes metadata prohibited on contained resources', () => {
    const prepared = service.prepareImportedResource(JSON.stringify({
      resourceType: 'Patient',
      meta: {
        versionId: '2',
        lastUpdated: '2026-01-01T00:00:00Z',
        security: [{code: 'R'}],
        tag: [{code: 'preserve'}]
      }
    }), [{resourceType: 'Patient', id: 'Patient-1'} as fhir.Resource]);

    expect(prepared.generatedId).toBeTrue();
    expect(prepared.resource.id).toBe('Patient-2');
    expect(prepared.removedMetadata).toEqual(['meta.versionId', 'meta.lastUpdated', 'meta.security']);
    expect((prepared.resource as any).meta).toEqual({tag: [{code: 'preserve'}]});
  });

  it('rejects malformed input, arrays, missing resourceType, nested resources, and duplicate ids', () => {
    expect(() => service.prepareImportedResource('{')).toThrowError('The selected file is not valid JSON.');
    expect(() => service.prepareImportedResource('[]'))
      .toThrowError('The selected file must contain one FHIR resource JSON object.');
    expect(() => service.prepareImportedResource('{}'))
      .toThrowError('The selected JSON does not have a valid resourceType.');
    expect(() => service.prepareImportedResource(JSON.stringify({
      resourceType: 'Patient',
      contained: [{resourceType: 'Observation'}]
    }))).toThrowError('A contained resource cannot contain nested resources.');
    expect(() => service.prepareImportedResource(
      JSON.stringify({resourceType: 'Patient', id: 'same-id'}),
      [{resourceType: 'Observation', id: 'same-id'} as fhir.Resource]
    )).toThrowError('A contained resource with id "same-id" already exists.');
  });

  it('rejects explicitly supplied non-string and empty ids instead of generating one', () => {
    [123, 0, true, false, null, ['abc'], {value: 'abc'}].forEach((id) => {
      expect(() => service.prepareImportedResource(JSON.stringify({resourceType: 'Patient', id})))
        .withContext(JSON.stringify(id))
        .toThrowError(`The resource id ${JSON.stringify(id)} must be a JSON string.`);
    });
    expect(() => service.prepareImportedResource(JSON.stringify({resourceType: 'Patient', id: ''})))
      .toThrowError('The resource id "" is not a valid FHIR id.');
  });

  it('detects a duplicate of an existing string id', () => {
    expect(() => service.prepareImportedResource(
      JSON.stringify({resourceType: 'Patient', id: '123'}),
      [{resourceType: 'Patient', id: '123'} as fhir.Resource]
    )).toThrowError('A contained resource with id "123" already exists.');
  });

  it('identifies the existing resource that uses a duplicate id', () => {
    let thrown: unknown;
    try {
      service.prepareImportedResource(
        JSON.stringify({resourceType: 'Patient', id: 'patient-1'}),
        [{resourceType: 'ValueSet', id: 'vs1'}, {resourceType: 'Patient', id: 'patient-1'}] as fhir.Resource[]
      );
    }
    catch(error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(DuplicateContainedResourceIdError);
    expect((thrown as DuplicateContainedResourceIdError).resourceId).toBe('patient-1');
    expect((thrown as DuplicateContainedResourceIdError).existingIndex).toBe(1);
  });

  it('does not report version issues for ValueSets, whether created or imported', () => {
    const records = [
      {
        resourceType: 'ValueSet',
        id: 'created-vs',
        info: {version: 'R5' as const, confidence: 'authoritative' as const, source: 'editor' as const}
      },
      {
        resourceType: 'ValueSet',
        id: 'imported-vs',
        info: {version: 'R4' as const, confidence: 'inferred' as const, source: 'questionnaire' as const}
      },
      {
        resourceType: 'ValueSet',
        id: 'unknown-vs',
        info: {version: null, confidence: 'unknown' as const, source: 'unknown' as const}
      }
    ];

    ['STU3', 'R4', 'R5'].forEach((target) => {
      expect(service.getCompatibilityIssues(records, target)).withContext(target).toEqual([]);
      expect(service.getCompatibilityWarning(records, target)).withContext(target).toBe('');
    });
  });

  it('describes how each resource version was recorded', () => {
    const warning = service.getCompatibilityWarning([
      {
        resourceType: 'Patient',
        id: 'created',
        info: {version: 'R5', confidence: 'authoritative', source: 'editor'}
      },
      {
        resourceType: 'Patient',
        id: 'imported',
        info: {version: 'R5', confidence: 'inferred', source: 'questionnaire'}
      },
      {
        resourceType: 'Patient',
        id: 'unknown',
        info: {version: null, confidence: 'unknown', source: 'unknown'}
      }
    ], 'R4');

    expect(warning).toContain('<li>Patient #created was created in Form Builder as FHIR R5.</li>');
    expect(warning).toContain('<li>Patient #imported was imported as FHIR R5.</li>');
    expect(warning).toContain('<li>Patient #unknown has an unknown FHIR version.</li>');
  });

  it('finds mismatched and unknown versions while accepting matching versions', () => {
    const records = [
      {
        resourceType: 'Patient',
        id: 'r4-patient',
        info: {version: 'R4' as const, confidence: 'inferred' as const, source: 'meta.profile' as const}
      },
      {
        resourceType: 'Observation',
        id: 'unknown-observation',
        info: {version: null, confidence: 'unknown' as const, source: 'unknown' as const}
      }
    ];

    expect(service.getCompatibilityIssues(records, 'R4').map((issue) => issue.kind))
      .toEqual(['unknown']);
    expect(service.getCompatibilityIssues(records, 'R5').map((issue) => issue.kind))
      .toEqual(['mismatch', 'unknown']);
    expect(service.getCompatibilityIssues(records, 'LHC-Forms')).toEqual([]);
  });

  it('restores autosaved provenance only to the matching contained resource', () => {
    const questionnaire = {
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [
        {resourceType: 'Patient', id: 'patient-1'},
        {resourceType: 'Observation', id: 'observation-1'}
      ]
    } as unknown as fhir.Questionnaire;
    const records = [{
      resourceType: 'Patient',
      id: 'patient-1',
      info: {version: 'R4' as const, confidence: 'inferred' as const, source: 'questionnaire' as const}
    }];

    service.applyVersionRecords(questionnaire, records);

    expect(service.getVersionInfo(questionnaire.contained[0])?.version).toBe('R4');
    expect(service.getVersionInfo(questionnaire.contained[1])).toBeNull();
  });

  it('escapes imported identifiers in compatibility warning HTML', () => {
    const warning = service.getCompatibilityWarning([{
      resourceType: '<Patient>',
      id: 'unsafe&value',
      info: {version: 'R4', confidence: 'inferred', source: 'questionnaire'}
    }], 'R5');

    expect(warning).toContain('&lt;Patient&gt; #unsafe&amp;value');
    expect(warning).not.toContain('<Patient>');
  });

  describe('Binary resources', () => {
    /**
     * Create a File with the given bytes.
     *
     * @param name - File name.
     * @param type - MIME type reported for the file.
     * @param bytes - File content.
     * @returns File object.
     */
    const makeFile = (name: string, type: string, bytes: number[]): File =>
      new File([new Uint8Array(bytes)], name, {type});

    it('creates a Binary with base64 data, the file type and an id from the file name', async () => {
      const binary = await service.createBinaryResource(makeFile('my photo.png', 'image/png', [1, 2, 3]));

      expect(binary.resourceType).toBe('Binary');
      expect(binary.id).toBe('my-photo');
      expect(binary.contentType).toBe('image/png');
      expect(binary.data).toBe('AQID');
      expect(service.getVersionInfo(binary)).toEqual({
        version: 'R5', confidence: 'authoritative', source: 'editor'
      });
    });

    it('makes the generated Binary id unique and falls back for unusable names and types', async () => {
      const existing = [
        {resourceType: 'Binary', id: 'logo'},
        {resourceType: 'Binary', id: 'logo-2'}
      ] as fhir.Resource[];

      expect((await service.createBinaryResource(makeFile('logo.svg', 'image/svg+xml', [1]), () => existing)).id)
        .toBe('logo-3');
      const unnamed = await service.createBinaryResource(makeFile('.bin', '', [1]), () => existing);
      expect(unnamed.id).toBe('Binary');
      expect(unnamed.contentType).toBe('application/octet-stream');
      expect((await service.createBinaryResource(makeFile(`${'a'.repeat(80)}.mp3`, 'audio/mpeg', [1]))).id)
        .toBe('a'.repeat(55));
    });

    it('rejects empty files and files larger than the size limit', async () => {
      await expectAsync(service.createBinaryResource(makeFile('empty.png', 'image/png', [])))
        .toBeRejectedWithError(/"empty\.png" is empty/);
      const largeFile = makeFile('large.mp4', 'video/mp4', [1]);
      Object.defineProperty(largeFile, 'size', {value: ContainedResourceService.MAX_BINARY_FILE_SIZE + 1});
      await expectAsync(service.createBinaryResource(largeFile))
        .toBeRejectedWithError('The file "large.mp4" is larger than 10 MB, the largest size that can be added as a contained resource.');
    });

    it('converts Binary data to STU3 content and back without changing the input', () => {
      const questionnaire = {
        resourceType: 'Questionnaire',
        contained: [
          {resourceType: 'Binary', id: 'b1', contentType: 'image/png', data: 'AQID', _data: {id: 'x'}},
          {resourceType: 'Patient', id: 'p1'}
        ]
      } as any;
      const original = structuredClone(questionnaire);

      const stu3 = service.convertContainedBinaries(questionnaire, 'STU3');

      expect(questionnaire).toEqual(original);
      expect(stu3).not.toBe(questionnaire);
      expect(stu3.contained[0]).toEqual({
        resourceType: 'Binary', id: 'b1', contentType: 'image/png', content: 'AQID', _content: {id: 'x'}
      });
      expect(stu3.contained[1]).toBe(questionnaire.contained[1]);
      expect(service.convertContainedBinaries(stu3, 'R4').contained[0]).toEqual(original.contained[0]);
    });

    it('leaves Binaries unchanged when they already use the target field, or for unknown targets', () => {
      const questionnaire = {
        contained: [
          {resourceType: 'Binary', id: 'b1', data: 'AQID'},
          {resourceType: 'Binary', id: 'b2', data: 'AQID', content: 'AQIE'}
        ]
      } as any;

      expect(service.convertContainedBinaries(questionnaire, 'R5')).toBe(questionnaire);
      expect(service.convertContainedBinaries(questionnaire, 'LHC-Forms')).toBe(questionnaire);
      const stu3 = service.convertContainedBinaries(questionnaire, 'STU3');
      expect(stu3.contained[0]).toEqual({resourceType: 'Binary', id: 'b1', content: 'AQID'});
      expect(stu3.contained[1]).toBe(questionnaire.contained[1]);
    });

    it('keeps only the target field of Binaries with the same value in content and data', () => {
      const questionnaire = {
        contained: [
          {resourceType: 'Binary', id: 'b1', data: 'AQID', content: 'AQID', _data: {id: 'x'}, _content: {id: 'x'}},
          {resourceType: 'Binary', id: 'b2', data: 'AQID', content: 'AQID', _data: {id: 'x'}}
        ]
      } as any;
      const original = structuredClone(questionnaire);

      expect(service.convertContainedBinaries(questionnaire, 'R4').contained).toEqual([
        {resourceType: 'Binary', id: 'b1', data: 'AQID', _data: {id: 'x'}},
        questionnaire.contained[1]
      ]);
      expect(service.convertContainedBinaries(questionnaire, 'STU3').contained[0])
        .toEqual({resourceType: 'Binary', id: 'b1', content: 'AQID', _content: {id: 'x'}});
      expect(questionnaire).toEqual(original);
    });

    it('detects Binaries with different values in content and data', () => {
      [
        {resourceType: 'Binary', data: 'AQID', content: 'AQIE'},
        {resourceType: 'Binary', data: 'AQID', content: 'AQID', _data: {id: 'x'}},
        {resourceType: 'Binary', _data: {id: 'x'}, content: 'AQID'}
      ].forEach((binary) => {
        expect(service.hasConflictingBinaryContent(binary)).withContext(JSON.stringify(binary)).toBeTrue();
      });
      [
        {resourceType: 'Binary', data: 'AQID', content: 'AQID'},
        {resourceType: 'Binary', data: 'AQID'},
        {resourceType: 'Binary', content: 'AQID'},
        {resourceType: 'Patient', data: 'AQID', content: 'AQIE'},
        null
      ].forEach((resource) => {
        expect(service.hasConflictingBinaryContent(resource)).withContext(JSON.stringify(resource)).toBeFalse();
      });
    });

    it('deduplicates Binary payloads and metadata with equivalent values', () => {
      const extension = [{url: 'urn:example:note', valueString: 'Sample'}];
      const binary: fhir.Binary & {content?: string, _content?: fhir.Element} = {
        resourceType: 'Binary', contentType: 'text/plain', id: 'b1',
        data: 'AQIDBAUG', _data: {id: 'metadata', extension},
        content: 'AQID BAUG', _content: {extension, id: 'metadata'}
      };
      const questionnaire = {contained: [binary]};

      expect(service.hasConflictingBinaryContent(binary)).toBeFalse();
      expect(service.convertContainedBinaries(questionnaire, 'R4').contained).toEqual([{
        resourceType: 'Binary', contentType: 'text/plain', id: 'b1', data: 'AQIDBAUG', _data: binary._data
      }]);
      expect(service.convertContainedBinaries(questionnaire, 'STU3').contained).toEqual([{
        resourceType: 'Binary', contentType: 'text/plain', id: 'b1', content: 'AQID BAUG', _content: binary._content
      }]);
    });

    it('reports Binary content missing from STU3 output only', () => {
      const resources: fhir.Binary[] = [
        {resourceType: 'Binary', id: 'empty', contentType: 'text/plain'},
        {resourceType: 'Binary', id: 'payload', contentType: 'text/plain', data: 'AQID'},
        {resourceType: 'Binary', id: 'extension', contentType: 'text/plain',
          _data: {extension: [{url: 'urn:example:reason', valueString: 'Unavailable'}]}}
      ];

      expect(service.getBinaryCompatibilityWarning(resources, 'R4')).toBe('');
      const warning = service.getBinaryCompatibilityWarning(resources, 'STU3');
      expect(warning).toContain('requires <code>Binary.content</code>');
      expect(warning).toContain('<li>Binary #empty</li>');
      expect(warning).not.toContain('#payload');
      expect(warning).not.toContain('#extension');
    });

    it('names unsupported STU3 Binary fields including nested references and primitive metadata', () => {
      const binary = {
        resourceType: 'Binary', id: 'asset', contentType: 'text/plain', data: 'QQ==',
        meta: {source: 'urn:example:source'},
        securityContext: {reference: 'Patient/123', type: 'Patient', identifier: {
          assigner: {reference: 'Organization/1', _type: {id: 'type-note'}}
        }},
        _data: {extension: [{url: 'urn:example:profile', valueCanonical: 'urn:example:definition'}]}
      } as fhir.Binary;
      const warning = service.getBinaryCompatibilityWarning([binary], 'STU3');
      for(const path of ['meta.source', 'securityContext.type', 'securityContext.identifier.assigner._type',
        '_data.extension.valueCanonical']) {
        expect(warning).toContain('<code>' + path + '</code>');
      }
      expect(warning).toContain('Binary #asset');
      for(const version of ['R4', 'R5']) {
        expect(service.getBinaryCompatibilityWarning([binary], version)).toBe('');
      }
    });

    it('accepts compatible references, array values and primitive extensions in STU3 Binaries', () => {
      const binary = {
        resourceType: 'Binary', id: 'asset', contentType: 'text/plain', data: 'QQ==',
        meta: {profile: ['urn:example:profile'], security: [{system: 'urn:example:codes', code: 'S'}]},
        securityContext: {reference: 'Patient/123', identifier: {type: {text: 'Record number'}}},
        _data: {extension: [{url: 'urn:example:timing', valueTiming: {repeat: {when: ['MORN']}}}]},
        __$fhirVersionInfo: {version: 'R4'}
      } as fhir.Binary;
      expect(service.getBinaryCompatibilityWarning([binary], 'STU3')).toBe('');
    });

    it('checks Attachment field support and the JSON type of size in each target release', () => {
      const binary = (attachment: object) => ({
        resourceType: 'Binary', id: 'asset', data: 'QQ==', contentType: 'text/plain',
        _data: {extension: [{url: 'urn:example:recording', valueAttachment: attachment}]}
      } as fhir.Binary);
      const modern = binary({size: '1024', duration: 1.5});
      const legacy = binary({size: 1024});
      for(const version of ['R4', 'STU3']) {
        const warning = service.getBinaryCompatibilityWarning([modern], version);
        expect(warning).toContain('<code>_data.extension.valueAttachment.size</code>');
        expect(warning).toContain('<code>_data.extension.valueAttachment.duration</code>');
        expect(service.getBinaryCompatibilityWarning([legacy], version)).toBe('');
      }
      expect(service.getBinaryCompatibilityWarning([modern], 'R5')).toBe('');
      expect(service.getBinaryCompatibilityWarning([legacy], 'R5')).toContain('_data.extension.valueAttachment.size');
    });

    it('checks scalar and repeating dosage fields in both directions', () => {
      const ratio = {numerator: {value: 2}, denominator: {value: 1}};
      const binary = (limit: object) => ({
        resourceType: 'Binary', contentType: 'text/plain', data: 'QQ==', securityContext: {
          reference: 'Patient/123', extension: [{url: 'urn:example:dose', valueDosage: {maxDosePerPeriod: limit}}]
        }
      } as fhir.Binary);
      expect(service.getBinaryCompatibilityWarning([binary(ratio)], 'R4')).toBe('');
      expect(service.getBinaryCompatibilityWarning([binary([ratio])], 'R5')).toBe('');
      expect(service.getBinaryCompatibilityWarning([binary([ratio])], 'R4')).toContain('expected a single value');
      expect(service.getBinaryCompatibilityWarning([binary(ratio)], 'R5')).toContain('expected an array');
    });

    it('checks release-specific identifiers and bound codes inside Binary extensions', () => {
      const binary = (name: string, comparator: string, timing: string[]) => ({
        resourceType: 'Binary', id: 'asset', contentType: 'text/plain', data: 'QQ==', _data: {
          extension: [
            {url: 'urn:example:expression', valueExpression: {name, language: 'text/fhirpath', expression: '1'}},
            {url: 'urn:example:quantity', valueQuantity: {value: 1, comparator}},
            {url: 'urn:example:timing', valueTiming: {repeat: {when: timing}}}
          ]
        }
      } as fhir.Binary);
      const modern = binary('pain_score', 'ad', ['MORN', 'IMD']);
      expect(service.getBinaryCompatibilityWarning([modern], 'R5')).toBe('');
      const r4 = service.getBinaryCompatibilityWarning([modern], 'R4');
      expect(r4).toContain('valueExpression.name</code> (expected id)');
      expect(r4).toContain('valueQuantity.comparator</code> (code outside the quantity-comparator value set)');
      expect(r4).toContain('valueTiming.repeat.when</code> (code outside the event-timing value set)');
      expect(service.getBinaryCompatibilityWarning([modern], 'STU3')).toContain('valueQuantity.comparator');
      const shared = binary('pain-score', '<=', ['MORN']);
      expect(service.getBinaryCompatibilityWarning([shared], 'R4')).toBe('');
      expect(service.getBinaryCompatibilityWarning([shared], 'R5')).toBe('');
    });

    it('reports missing signature fields only where required and accepts primitive extensions and STU3 choices', () => {
      const binary = (signature: object) => ({
        resourceType: 'Binary', contentType: 'text/plain', data: 'QQ==', _data: {
          extension: [{url: 'urn:example:signature', valueSignature: signature}]
        }
      } as fhir.Binary);
      const incomplete = binary({sigFormat: 'text/plain', data: 'QQ=='});
      expect(service.getBinaryCompatibilityWarning([incomplete], 'R5')).toBe('');
      for(const field of ['type', 'when', 'who']) {
        expect(service.getBinaryCompatibilityWarning([incomplete], 'R4'))
          .toContain('valueSignature.' + field + '</code> (required)');
      }
      const common = {type: [{code: 'signature'}], _when: {extension: [{url: 'urn:example:time', valueBoolean: true}]}};
      expect(service.getBinaryCompatibilityWarning([binary({...common, who: {reference: 'Practitioner/1'}})], 'R4')).toBe('');
      expect(service.getBinaryCompatibilityWarning([binary({...common, whoUri: 'urn:example:signer'})], 'STU3')).toBe('');
    });

    it('detects STU3 signature fields in a directly uploaded Binary without a version profile', () => {
      const signature = {
        type: [{code: 'signature'}], when: '2025-12-01T12:00:00Z',
        whoUri: 'urn:example:signer', onBehalfOfReference: {reference: 'Organization/1'},
        contentType: 'text/plain', blob: 'Qg=='
      };
      const metadata = {extension: [{url: 'urn:example:signature', valueSignature: signature}]};
      const binary = {resourceType: 'Binary', id: 'asset', contentType: 'text/plain', content: 'QQ==', _content: metadata};
      const {resource, versionInfo} = service.prepareImportedResource(JSON.stringify(binary));

      expect(versionInfo.version).toBeNull();
      expect(service.getBinaryCompatibilityWarning([resource], 'STU3')).toBe('');
      for(const version of ['R4', 'R5']) {
        const warning = service.getBinaryCompatibilityWarning([resource], version);
        for(const field of ['whoUri', 'onBehalfOfReference', 'contentType', 'blob']) {
          expect(warning).toContain('_data.extension.valueSignature.' + field + '</code> (unsupported field)');
        }
      }
      expect(service.convertContainedBinaries({contained: [resource]}, 'STU3').contained[0])
        .toEqual(jasmine.objectContaining(binary));
    });

    it('checks nested modern signatures for STU3 without treating Binary.data as signature data', () => {
      const signature = {
        type: [{code: 'signature'}], when: '2025-12-01T12:00:00Z', who: {reference: 'Practitioner/1'},
        onBehalfOf: {reference: 'Organization/1'}, sigFormat: 'text/plain', targetFormat: 'text/plain', data: 'Qg=='
      };
      const binary = {
        resourceType: 'Binary', id: 'asset', contentType: 'text/plain', data: 'QQ==',
        securityContext: {reference: 'Patient/1', extension: [{
          url: 'urn:example:outer', extension: [{url: 'urn:example:signature', valueSignature: signature}]
        }]}
      } as fhir.Binary;

      for(const version of ['R4', 'R5']) {
        expect(service.getBinaryCompatibilityWarning([binary], version)).toBe('');
      }
      const warning = service.getBinaryCompatibilityWarning([binary], 'STU3');
      for(const field of ['who', 'onBehalfOf', 'sigFormat', 'targetFormat', 'data']) {
        expect(warning).toContain('securityContext.extension.extension.valueSignature.' + field + '</code> (unsupported field)');
      }
      expect(warning).not.toContain('<code>data</code>');
    });

    it('accepts an extension-only STU3 signer and warns about its primitive metadata for R5', () => {
      const signature = {
        type: [{code: 'signature'}], when: '2025-12-01T12:00:00Z',
        _whoUri: {extension: [{url: 'urn:example:signer', valueString: 'Signer'}]}
      };
      const {resource} = service.prepareImportedResource(JSON.stringify({
        resourceType: 'Binary', id: 'asset', contentType: 'text/plain', data: 'QQ==',
        _data: {extension: [{url: 'urn:example:signature', valueSignature: signature}]}
      }));

      expect(service.getBinaryCompatibilityWarning([resource], 'STU3')).toBe('');
      expect(service.getBinaryCompatibilityWarning([resource], 'R5')).toContain('valueSignature._whoUri');
    });

    it('builds an escaped warning listing Binaries with conflicting content and data', () => {
      expect(service.getConflictingBinaryContentWarning(undefined)).toBe('');
      expect(service.getConflictingBinaryContentWarning([
        {resourceType: 'Binary', id: 'ok', data: 'AQID'} as fhir.Resource
      ])).toBe('');

      const warning = service.getConflictingBinaryContentWarning([
        {resourceType: 'Binary', id: 'a<b', data: 'AQID', content: 'AQIE'},
        {resourceType: 'Binary', id: 'ok', data: 'AQID'},
        {resourceType: 'Binary', data: 'AQID', content: 'AQIE'}
      ] as any);

      expect(warning).toContain('<li>Binary #a&lt;b</li><li>Binary</li></ul>');
      expect(warning).not.toContain('#ok');
      expect(warning).toContain('which is not valid FHIR');
      expect(warning).toContain('use Replace');
    });

    it('keeps both fields of an imported Binary with different content and data', () => {
      const prepared = service.prepareImportedResource({
        resourceType: 'Binary', id: 'b1', data: 'AQID', content: 'AQIE'
      } as any);

      expect(prepared.resource).toEqual(jasmine.objectContaining({data: 'AQID', content: 'AQIE'}));
      expect(service.hasConflictingBinaryContent(prepared.resource)).toBeTrue();
    });

    it('moves the content of an imported STU3 Binary to data', () => {
      const prepared = service.prepareImportedResource({
        resourceType: 'Binary', id: 'b1', contentType: 'image/png', content: 'AQID'
      } as any);

      expect(prepared.resource).toEqual(jasmine.objectContaining({data: 'AQID'}));
      expect((prepared.resource as any).content).toBeUndefined();
    });

    it('does not report version issues for Binaries', () => {
      const records = [{
        resourceType: 'Binary',
        id: 'b1',
        info: {version: null, confidence: 'unknown' as const, source: 'unknown' as const}
      }];

      expect(service.getCompatibilityIssues(records, 'STU3')).toEqual([]);
      expect(service.getCompatibilityIssues(records, 'R4')).toEqual([]);
    });
  });

  describe('resource ids', () => {
    const existing = [
      {resourceType: 'Binary', id: 'logo'},
      {resourceType: 'ValueSet', id: 'vs1'}
    ] as fhir.Resource[];

    it('accepts a valid unique id, and the resource\'s own id', () => {
      expect(service.getResourceIdError('new-logo.v2', existing, 0)).toBe('');
      expect(service.getResourceIdError('logo', existing, 0)).toBe('');
    });

    it('rejects an empty, invalid or duplicate id', () => {
      expect(service.getResourceIdError('', existing, 0)).toBe('Id is required.');
      ['new logo', ' logo', 'logo#1', 'a'.repeat(65)].forEach((id) => {
        expect(service.getResourceIdError(id, existing, 0)).withContext(id)
          .toBe('Id must be 1 to 64 characters, using only letters, digits, "-" and ".".');
      });
      expect(service.getResourceIdError('vs1', existing, 0)).toBe('Id must be unique.');
      expect(service.getResourceIdError('logo', existing)).toBe('Id must be unique.');
    });

    it('finds local references to a resource, skipping the resource itself', () => {
      const questionnaire = {
        resourceType: 'Questionnaire',
        status: 'draft',
        contained: [
          {resourceType: 'Binary', id: 'logo', data: 'AQID'},
          {resourceType: 'ValueSet', id: 'vs1', status: 'draft'}
        ],
        item: [{
          linkId: 'q1',
          type: 'choice',
          answerValueSet: '#vs1',
          __$helpText: {
            linkId: 'q1-help',
            type: 'display',
            text: 'Help',
            _text: {extension: [{
              url: 'http://hl7.org/fhir/StructureDefinition/rendering-xhtml',
              valueString: '<img src=\'#logo\'/>'
            }]}
          }
        }]
      } as unknown as fhir.Questionnaire;

      expect(service.findLocalReferencePath(questionnaire, 'vs1'))
        .toBe(`Questionnaire.item.where(linkId='q1').answerValueSet`);
      expect(service.findLocalReferencePath(questionnaire, 'logo')).toBe(
        `Questionnaire.item.where(linkId='q1').item.where(linkId='q1-help')._text` +
        `.extension('http://hl7.org/fhir/StructureDefinition/rendering-xhtml').valueString`
      );
      expect(service.findLocalReferencePath(questionnaire, 'unused')).toBe('');
      expect(service.findLocalReferencePath(questionnaire, undefined)).toBe('');
      expect(service.findLocalReferencePath(undefined, 'logo')).toBe('');
    });

    it('finds a reference in the resource itself only when it is not skipped', () => {
      const questionnaire = {
        resourceType: 'Questionnaire',
        status: 'draft',
        contained: [{
          resourceType: 'Binary',
          id: 'logo',
          data: 'AQID',
          _data: {extension: [{url: 'http://example.org/source', valueReference: {reference: '#logo'}}]}
        }]
      } as unknown as fhir.Questionnaire;

      expect(service.findLocalReferencePath(questionnaire, 'logo')).toBe('');
      expect(service.findLocalReferencePath(questionnaire, 'logo', false)).toBe(
        `Questionnaire.contained.where(id='logo')._data.extension('http://example.org/source').valueReference.reference`
      );
    });

    it('compares decoded src and href attribute values in XHTML', () => {
      /**
       * Build a Questionnaire whose item text has a rendering-xhtml extension.
       *
       * @param xhtml - XHTML for the extension value.
       * @returns Questionnaire with a contained Binary 'logo'.
       */
      const withXhtml = (xhtml: string) => ({
        resourceType: 'Questionnaire',
        status: 'draft',
        contained: [{resourceType: 'Binary', id: 'logo', data: 'AQID'}],
        item: [{
          linkId: 'q1',
          type: 'display',
          _text: {extension: [{
            url: 'http://hl7.org/fhir/StructureDefinition/rendering-xhtml',
            valueString: xhtml
          }]}
        }]
      } as unknown as fhir.Questionnaire);
      const extensionPath = `Questionnaire.item.where(linkId='q1')._text` +
        `.extension('http://hl7.org/fhir/StructureDefinition/rendering-xhtml').valueString`;

      [
        '<img src="&#35;logo"/>',
        '<img src="&#x23;logo"/>',
        '<img src="#logo"/>',
        '<img src=#logo>',
        '<p>See <a href=" #logo ">logo</a></p>',
        '<IMG SRC="#logo"/>'
      ].forEach((xhtml) => {
        expect(service.findLocalReferencePath(withXhtml(xhtml), 'logo')).withContext(xhtml).toBe(extensionPath);
      });

      [
        '<p>Example: src="#logo"</p>',
        '<p>href=#logo</p>',
        '<img alt="#logo" src="#logo-2"/>',
        '<!-- <img src="#logo"/> -->'
      ].forEach((xhtml) => {
        expect(service.findLocalReferencePath(withXhtml(xhtml), 'logo')).withContext(xhtml).toBe('');
      });

      const withNarrative = {
        resourceType: 'Questionnaire',
        status: 'draft',
        text: {status: 'generated', div: '<div xmlns="http://www.w3.org/1999/xhtml"><img src="&#35;logo"/></div>'},
        contained: [{resourceType: 'Binary', id: 'logo', data: 'AQID'}]
      } as unknown as fhir.Questionnaire;
      expect(service.findLocalReferencePath(withNarrative, 'logo')).toBe('Questionnaire.text.div');
    });
  });
});
